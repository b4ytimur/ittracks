// Habits inside other habits. A group (a build habit whose Schedule is a group) has no days of
// its own: each day is worked out from the habits inside it (engine/rollup.ts) and stored as
// the group's Occurrence, so streaks, Stats, History, export and the API read groups like any
// habit. A routine has days of its own (its Schedule), and on each of them it is judged from
// the habits inside that were due that day; a habit inside can follow it (a Follow schedule)
// and be due whenever it is. The stored results are derived data: syncParents writes them
// again from the habits that were inside on each day. Moving a habit in or out applies from
// that day on (habit.earlierParents keeps where it sat before), so past days keep their habits.
import { and, eq, gte, inArray, isNotNull, like, lte, or } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence, pause, slot, variant } from './db/schema';
import { dueOn, isFollow, isGroup, rollupRuleOf, type Done, type ParentDue, type RollupRule, type Schedule } from '#lib/engine/schedule.ts';
import { rollupDay, rollupFinished, type ChildDay, type GroupDay } from '#lib/engine/rollup.ts';
import { deepestFirst, parentOn, parentsEver, type EarlierParent } from '#lib/engine/tree.ts';
import { scheduleOn, type EarlierSchedule } from '#lib/engine/unlogged.ts';
import { carriesOver } from '#lib/engine/backfill.ts';
import { pauseOn, type Pause } from '#lib/engine/pause.ts';
import { markedVia } from './core/events';
import { occurrenceIdOf } from './ids';
import { pausesOf } from './rest-days';
import { getViews } from './settings';
import { manualOrder } from '#lib/views.ts';

interface GroupRow {
	id: string;
	parentId: string | null;
	startDate: string;
	schedule: unknown;
	earlierSchedules: EarlierSchedule[] | null;
	unlogged: string;
	archived: boolean;
}

/** The parent's rule on a day, from the schedule it had then. */
function ruleOn(g: GroupRow, date: string): RollupRule {
	return rollupRuleOf(scheduleOn(g.schedule as Schedule, g.earlierSchedules, date));
}

type HabitRow = typeof habit.$inferSelect;

/** A habit's place in the tree over time: where it sits now, and where it sat before. */
interface Member {
	id: string;
	parentId: string | null;
	earlierParents: EarlierParent[] | null;
	direction: string;
}

/** The build habits that sat in `parentId` on some day. */
const membersOf = <T extends Member>(all: T[], parentId: string): T[] =>
	all.filter((h) => h.direction === 'build' && parentsEver(h.parentId, h.earlierParents).includes(parentId));

/** Was `h` inside `parentId` on `date`? */
const insideOn = (h: Member, parentId: string, date: string) => parentOn(h.parentId, h.earlierParents, date) === parentId;

/** Build habits that sit in `parentId` now or sat in it before (not archived ones, unless asked). */
function everInside(parentId: string, opts: { archived?: boolean } = {}): (Member & { name: string; accountId: string; sortOrder: number; archived: boolean })[] {
	return db
		.select({
			id: habit.id,
			parentId: habit.parentId,
			earlierParents: habit.earlierParents,
			direction: habit.direction,
			name: habit.name,
			accountId: habit.accountId,
			sortOrder: habit.sortOrder,
			archived: habit.archived
		})
		.from(habit)
		.where(and(eq(habit.direction, 'build'), or(eq(habit.parentId, parentId), like(habit.earlierParents, `%"${parentId}"%`))))
		.all()
		.filter((h) => (opts.archived || !h.archived) && parentsEver(h.parentId, h.earlierParents).includes(parentId));
}

/** The build habits inside a parent on a date (now, with no date); archived ones only when asked. */
export function insideAt(parentId: string, date?: string, opts: { archived?: boolean } = {}) {
	return everInside(parentId, opts).filter((h) => (date ? insideOn(h, parentId, date) : h.parentId === parentId));
}

/** The account's build habits with their parent links, for tree checks. */
export function habitTree(accountId: string) {
	return db
		.select({ id: habit.id, parentId: habit.parentId, schedule: habit.schedule, archived: habit.archived, direction: habit.direction, name: habit.name })
		.from(habit)
		.where(eq(habit.accountId, accountId))
		.all();
}

/** A routine's past day that became done or skipped, or stopped being either, from the habits inside it. `gone`: it turned out to have none. */
export interface Flipped {
	habitId: string;
	date: string;
	gone?: boolean;
}

/** Whether a day nobody logged is no miss: the habit ignores those (not one with a note), its plan carries over to the next day, or it was paused. */
export const noMiss = (h: Pick<GroupRow, 'id' | 'schedule' | 'earlierSchedules' | 'unlogged'>, date: string, pauses: Pause[], noted = false): boolean =>
	(h.unlogged === 'ignore' && !noted) || carriesOver(scheduleOn(h.schedule as Schedule, h.earlierSchedules, date), date) || !!pauseOn(pauses, h.id, date);

/** Of these dates, those on which a habit that is or was in this one was done or skipped. */
export function actedInside(parentId: string, dates: string[]): Set<string> {
	const members = everInside(parentId, { archived: true }).map((h) => h.id);
	if (!members.length) return new Set();
	const rows = db
		.select({ date: occurrence.date })
		.from(occurrence)
		.where(and(inArray(occurrence.habitId, members), inArray(occurrence.date, dates), inArray(occurrence.status, ['done', 'skipped'])))
		.all();
	return new Set(rows.map((r) => r.date));
}

/**
 * Write every group's and routine's days from the habits inside them, deepest first, from the
 * parent's start through today. The habits inside should be settled first (see today.ts), so
 * their past days are final. A parent keeps the days from before it was archived, and those that
 * were done since. Archived habits inside still count for the days they were logged. Returns the routines' past days that flipped
 * between done (or skipped) and not, since a plan that carries over moves with them.
 */
export function syncParents(accountId: string, today: string, pauses: Pause[]): Flipped[] {
	const all = db
		.select({
			id: habit.id,
			parentId: habit.parentId,
			startDate: habit.startDate,
			schedule: habit.schedule,
			earlierSchedules: habit.earlierSchedules,
			unlogged: habit.unlogged,
			settledThrough: habit.settledThrough,
			archived: habit.archived,
			away: habit.away,
			direction: habit.direction,
			earlierParents: habit.earlierParents
		})
		.from(habit)
		.where(eq(habit.accountId, accountId))
		.all();
	// Habits that hold habits now, or held some on days they keep.
	const withKids = new Set(all.filter((h) => h.direction === 'build').flatMap((h) => parentsEver(h.parentId, h.earlierParents)));
	const parents = all.filter(
		(h) => h.direction === 'build' && (!h.archived || h.away) && h.schedule && (isGroup(h.schedule as Schedule) || withKids.has(h.id))
	);
	const flipped: Flipped[] = [];
	for (const g of deepestFirst(parents, all)) {
		if (isGroup(g.schedule as Schedule)) syncGroup(g, all, today, pauses);
		else flipped.push(...syncRoutine(g, all, today, pauses));
	}
	return flipped;
}

/** A habit's day as the group or routine it was in counts it. */
type Inside = ChildDay & { finishedAt: Date | null };
type Written = Pick<typeof occurrence.$inferSelect, 'status' | 'level' | 'rollup' | 'finishedAt'>;

/** What a day worked out from the habits inside is written as. */
const written = (day: GroupDay, inside: Inside[], rule: RollupRule): Written => ({ status: day.status, level: day.level, rollup: { done: day.done, total: day.total }, finishedAt: rollupFinished(inside, day, rule) });
const sameDay = (a: Written, b: Written) =>
	a.status === b.status && a.level === b.level && a.rollup?.done === b.rollup?.done && a.rollup?.total === b.rollup?.total && a.finishedAt?.getTime() === b.finishedAt?.getTime();

/** Planned before the pause that now covers it: not due any more. */
const resting = (day: { habitId: string; date: string; status: string }, pauses: Pause[]) => day.status === 'due' && !!pauseOn(pauses, day.habitId, day.date);

const acted = (status: string) => status === 'done' || status === 'skipped';

/** A routine's past day that would go, but for its note: it wasn't due then, and counts as nothing until something is logged on it. */
export const FOR_NOTE = { status: 'due', level: null, rollup: null, finishedAt: null, extra: true } as const;
export const leftForNote = (o: { status: string; notes: string | null; extra: boolean; rollup: object | null }) => o.status === 'due' && !!o.notes && o.extra && !o.rollup;

/** Whether a habit that follows its routine has a day, and a miss, with this one of the routine, when nobody logs it. */
function followsOn(h: GroupRow & Pick<HabitRow, 'away'>, of: { date: string; variantId: string | null }, pauses: Pause[]): boolean {
	const s = scheduleOn(h.schedule as Schedule, h.earlierSchedules, of.date);
	return (!h.archived || !!h.away) && h.unlogged !== 'ignore' && h.startDate <= of.date && isFollow(s) && !pauseOn(pauses, h.id, of.date) && !!dueOn(s, [], of.date, () => of.variantId ?? '');
}

/**
 * A routine's days are its own (its schedule, settled like any habit's). On each one, the
 * habits inside that were due that day decide it; a day with none of them due stays as it
 * was logged, like any Yes or no day. In a pause nothing was due, so there it is no miss: a
 * day that would be one goes, or stays open with its note. So does a past day that is still
 * open because something in it was done or skipped (see settlePast), where that isn't enough,
 * or because it was opened by hand: what follows the routine wasn't done then. A day that is
 * over waits until the habits inside are settled that far: one left open on it may be a miss.
 */
function syncRoutine(r: GroupRow, all: (Member & GroupRow & Pick<HabitRow, 'away' | 'settledThrough'>)[], today: string, pauses: Pause[]): Flipped[] {
	const members = new Map(membersOf(all, r.id).map((h) => [h.id, h]));
	const kids = [...members.keys()];
	const own = db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, level: occurrence.level, rollup: occurrence.rollup, finishedAt: occurrence.finishedAt, notes: occurrence.notes, extra: occurrence.extra, variantId: occurrence.variantId })
		.from(occurrence)
		.where(and(eq(occurrence.habitId, r.id), lte(occurrence.date, today)))
		.all();
	const flipped: Flipped[] = [];
	if (!own.length) return flipped;
	const days = new Map<string, Inside[]>();
	const waits = new Set<string>();
	if (kids.length) {
		const rows = db
			.select({ habitId: occurrence.habitId, date: occurrence.date, status: occurrence.status, level: occurrence.level, extra: occurrence.extra, finishedAt: occurrence.finishedAt })
			.from(occurrence)
			.where(and(inArray(occurrence.habitId, kids), inArray(occurrence.date, [...new Set(own.map((o) => o.date))])))
			.all()
			// Only habits that were inside it that day.
			.filter((row) => insideOn(members.get(row.habitId)!, r.id, row.date) && !resting(row, pauses));
		for (const row of rows) {
			days.set(row.date, [...(days.get(row.date) ?? []), row]);
			if (row.status === 'due' && !row.extra && row.date < today && (members.get(row.habitId)!.settledThrough ?? '') < row.date) waits.add(row.date);
		}
		for (const row of own) {
			if (row.status !== 'due' || row.date >= today || row.extra || !days.has(row.date) || !noMiss(r, row.date, pauses) || pauseOn(pauses, r.id, row.date)) continue;
			const logged = new Set(rows.filter((o) => o.date === row.date).map((o) => o.habitId));
			for (const h of members.values())
				if (!logged.has(h.id) && insideOn(h, r.id, row.date) && followsOn(h, row, pauses)) days.get(row.date)!.push({ status: 'missed', finishedAt: null });
		}
	}
	db.transaction((tx) => {
		for (const row of own) {
			if (waits.has(row.date) || (row.date < today && leftForNote(row))) continue;
			const inside = days.get(row.date) ?? [];
			const rule = ruleOn(r, row.date);
			const day = rollupDay(inside, rule, { past: row.date < today });
			if (row.status === 'due' && row.date < today && (!day || day.status === 'missed') && (row.extra || noMiss(r, row.date, pauses, !!row.notes))) {
				if (row.notes) tx.update(occurrence).set(FOR_NOTE).where(eq(occurrence.id, row.id)).run();
				else tx.delete(occurrence).where(eq(occurrence.id, row.id)).run();
				// A day off too: by the plan as it is now it may have been due, and is a miss then.
				flipped.push({ habitId: r.id, date: row.date, gone: true });
				continue;
			}
			if (!day) {
				if (row.rollup) tx.update(occurrence).set({ rollup: null }).where(eq(occurrence.id, row.id)).run();
				continue;
			}
			const next = written(day, inside, rule);
			if (row.date < today && acted(row.status) !== acted(day.status)) flipped.push({ habitId: r.id, date: row.date });
			if (next.status === 'missed' && pauseOn(pauses, r.id, row.date)) {
				if (row.notes) tx.update(occurrence).set(FOR_NOTE).where(eq(occurrence.id, row.id)).run();
				else tx.delete(occurrence).where(eq(occurrence.id, row.id)).run();
				continue;
			}
			if (sameDay(row, next)) continue;
			tx.update(occurrence).set(next).where(eq(occurrence.id, row.id)).run();
		}
	});
	return flipped;
}

/**
 * After a habit left (deleted, or moved elsewhere): a day of these routines that only it decided has nothing left to
 * follow from. It stays as it came out, and from now on that is what was logged on the routine itself. A group has no
 * such days: nothing is logged on it.
 */
export function keepRoutineDays(tx: Pick<typeof db, 'select' | 'update'>, parents: string[]) {
	const routines = tx.select({ id: habit.id, schedule: habit.schedule }).from(habit).where(inArray(habit.id, parents)).all().filter((h) => !isGroup(h.schedule as Schedule | null));
	for (const { id } of routines) {
		const kids = tx.select({ id: habit.id, parentId: habit.parentId, earlierParents: habit.earlierParents }).from(habit).all().filter((h) => parentsEver(h.parentId, h.earlierParents).includes(id));
		const alone = tx
			.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, level: occurrence.level, finishedAt: occurrence.finishedAt })
			.from(occurrence)
			.where(and(eq(occurrence.habitId, id), isNotNull(occurrence.rollup)))
			.all()
			.filter(({ date }) => {
				const inside = kids.filter((k) => parentOn(k.parentId, k.earlierParents, date) === id).map((k) => k.id);
				return !inside.length || !tx.select({ id: occurrence.id }).from(occurrence).where(and(inArray(occurrence.habitId, inside), eq(occurrence.date, date), eq(occurrence.extra, false))).get();
			});
		for (const { id: day, date: _, ...said } of alone) {
			tx.update(occurrence).set({ rollup: null }).where(eq(occurrence.id, day)).run();
			if (!acted(said.status)) continue;
			// Opened first: only a change is on record as something a person did.
			tx.update(occurrence).set({ status: 'due', level: null, finishedAt: null }).where(eq(occurrence.id, day)).run();
			tx.update(occurrence).set(said).where(eq(occurrence.id, day)).run();
		}
	}
}

/**
 * For a habit that follows its parent: what the parent has due each day. Up to today, the
 * parent's own Occurrences say (a day logged when nothing was due doesn't count, and neither
 * does a paused one, whatever was done on it: that comes from the habits inside, so what
 * follows can't come from that again); after today, its schedule does. A parent that is gone,
 * a group, or a break habit has nothing due, so neither does the habit that follows it.
 */
export function parentDueFor(childId: string, today: string): ParentDue {
	const child = db.select({ parentId: habit.parentId, earlierParents: habit.earlierParents }).from(habit).where(eq(habit.id, childId)).get();
	if (!child) return () => null;
	// The routine it sat in on each day: a habit moved out keeps its old routine's days for its past.
	const due = new Map(parentsEver(child.parentId, child.earlierParents).map((id) => [id, dueOf(id, today)]));
	return (date) => {
		const id = parentOn(child.parentId, child.earlierParents, date);
		return id ? (due.get(id)?.(date) ?? null) : null;
	};
}

/**
 * What one habit has due each day, for the habits that follow it. Up to today, its own
 * Occurrences say; after today, its schedule does.
 */
function dueOf(parentId: string, today: string): ParentDue {
	const parent = db
		.select({ id: habit.id, accountId: habit.accountId, schedule: habit.schedule, earlierSchedules: habit.earlierSchedules, direction: habit.direction })
		.from(habit)
		.where(eq(habit.id, parentId))
		.get();
	if (!parent || parent.direction !== 'build' || !parent.schedule || isGroup(parent.schedule as Schedule)) return () => null;
	const pauses: Pause[] = db.select({ habitId: pause.habitId, start: pause.start, end: pause.end }).from(pause).where(eq(pause.accountId, parent.accountId)).all();
	const rows = db
		.select({ date: occurrence.date, variantId: occurrence.variantId, status: occurrence.status, extra: occurrence.extra })
		.from(occurrence)
		.where(eq(occurrence.habitId, parent.id))
		.all();
	const byDate = new Map<string, string>();
	for (const r of rows)
		if (!r.extra && !pauseOn(pauses, parent.id, r.date)) byDate.set(r.date, r.variantId ?? '');
	const acted = rows.filter((r) => r.status === 'done' || r.status === 'skipped') as (Done & { extra: boolean })[];
	return (date) => {
		if (date <= today) return byDate.get(date) ?? null;
		if (pauseOn(pauses, parent.id, date)) return null;
		const s = scheduleOn(parent.schedule as Schedule, parent.earlierSchedules, date);
		// A parent that follows its own parent: one level up decides.
		return dueOn(s, acted.filter((a) => a.date < date), date, isFollow(s) ? parentDueFor(parent.id, today) : undefined);
	};
}

/** For a habit that follows its parent, what the parent has due; undefined for any other schedule. */
export const followDue = (habitId: string, schedule: unknown, today: string): ParentDue | undefined =>
	isFollow(schedule as Schedule | null) ? parentDueFor(habitId, today) : undefined;

/**
 * A routine: a build habit with a schedule of its own (not a group) and habits inside it, now
 * or, with a date, on that day (habits moved out later still count for its days before).
 */
export function isRoutine(habitId: string, date?: string): boolean {
	const h = db.select({ schedule: habit.schedule, direction: habit.direction }).from(habit).where(eq(habit.id, habitId)).get();
	if (!h || h.direction !== 'build' || !h.schedule || isGroup(h.schedule as Schedule)) return false;
	if (date) return everInside(habitId, { archived: true }).some((k) => insideOn(k, habitId, date));
	return !!db
		.select({ id: habit.id })
		.from(habit)
		.where(and(eq(habit.parentId, habitId), eq(habit.direction, 'build')))
		.get();
}

/** Does any Variant of this habit have a Slot? A habit with Tasks of its own can't hold habits yet. */
export function hasOwnTasks(habitId: string): boolean {
	return !!db
		.select({ id: slot.id })
		.from(slot)
		.innerJoin(variant, eq(slot.variantId, variant.id))
		.where(and(eq(variant.habitId, habitId), eq(variant.archived, false)))
		.get();
}

/**
 * The Occurrences of the habits inside a parent on a date (that were inside it that day), in the account's My order
 * (Today's grips), then by name: the routine runner goes through them in that order. One in the archive now is among
 * them on the days it still counts for, those before it went there.
 */
export function kidsOn(parentId: string, date: string) {
	const byName = insideAt(parentId, date, { archived: true }).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
	if (!byName.length) return [];
	const kids = manualOrder(byName, getViews(byName[0].accountId).today.order, (k) => k.id);
	const occs = new Map(
		db
			.select()
			.from(occurrence)
			.where(and(inArray(occurrence.habitId, kids.map((k) => k.id)), eq(occurrence.date, date)))
			.all()
			.map((o) => [o.habitId, o])
	);
	const pauses = kids.some((k) => k.archived) ? pausesOf(kids[0].accountId) : [];
	return kids.flatMap((k) => {
		const occ = occs.get(k.id);
		return occ && !(k.archived && resting(occ, pauses)) ? [{ occ, habit: { id: k.id, name: k.name, accountId: k.accountId } }] : [];
	});
}

/**
 * The habits inside a routine's day that its own Done or Skip marked, still as it left them:
 * what its Undo takes back. None for a routine done only through the habits inside it.
 */
export function markedBy(accountId: string, occ: { id: string; habitId: string; date: string }) {
	if (!isRoutine(occ.habitId, occ.date)) return [];
	return kidsOn(occ.habitId, occ.date).filter(
		(k) => !k.occ.extra && (k.occ.status === 'done' || k.occ.status === 'skipped') && markedVia(accountId, k.habit.id, occ.date) === occ.id
	);
}

function syncGroup(g: GroupRow, all: Member[], today: string, pauses: Pause[]) {
	const members = new Map(membersOf(all, g.id).map((h) => [h.id, h]));
	const kids = [...members.keys()];
	const days = new Map<string, Inside[]>();
	if (kids.length && g.startDate <= today) {
		const rows = db
			.select({ habitId: occurrence.habitId, date: occurrence.date, status: occurrence.status, extra: occurrence.extra, finishedAt: occurrence.finishedAt })
			.from(occurrence)
			.where(and(inArray(occurrence.habitId, kids), gte(occurrence.date, g.startDate), lte(occurrence.date, today)))
			.all()
			// Only habits that were inside it that day: a move applies from that day on.
			.filter((r) => insideOn(members.get(r.habitId)!, g.id, r.date) && !resting(r, pauses));
		for (const r of rows) days.set(r.date, [...(days.get(r.date) ?? []), r]);
	}
	const want = new Map<string, Written>();
	for (const [date, children] of days) {
		const rule = ruleOn(g, date);
		const day = rollupDay(children, rule, { past: date < today });
		// On a paused day nothing was due: only a day that was done anyway is kept.
		if (day && (day.status === 'done' || !pauseOn(pauses, g.id, date))) want.set(date, written(day, children, rule));
	}
	const have = db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, level: occurrence.level, rollup: occurrence.rollup, finishedAt: occurrence.finishedAt })
		.from(occurrence)
		.where(eq(occurrence.habitId, g.id))
		.all();
	db.transaction((tx) => {
		const seen = new Set<string>();
		for (const row of have) {
			const day = want.get(row.date);
			if (!day || seen.has(row.date)) {
				tx.delete(occurrence).where(eq(occurrence.id, row.id)).run();
				continue;
			}
			seen.add(row.date);
			if (!sameDay(row, day)) tx.update(occurrence).set(day).where(eq(occurrence.id, row.id)).run();
		}
		for (const [date, day] of want)
			if (!seen.has(date)) tx.insert(occurrence).values({ id: occurrenceIdOf(g.id, date), habitId: g.id, variantId: null, date, picks: null, notes: null, extra: false, goals: null, ...day }).run();
	});
}

/** Is this habit a group? */
export function isGroupHabit(habitId: string): boolean {
	const h = db.select({ schedule: habit.schedule }).from(habit).where(eq(habit.id, habitId)).get();
	return isGroup(h?.schedule as Schedule | null);
}
