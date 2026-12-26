// The days that follow from what people did, worked out again with the app's own rules (today.ts,
// rollup.ts) after a change here or a merge. Every device runs this for the same rows, so they end with
// the same days without sending them: what is done, missed and skipped, and the days of groups and routines.
import { and, asc, eq, exists, gte, inArray, isNotNull, isNull, lte, min, notExists } from 'drizzle-orm';
import { addDays } from '#lib/engine/dates.ts';
import { carriesOver, dependsOnHistory } from '#lib/engine/backfill.ts';
import { awayAsPauses, pauseOn } from '#lib/engine/pause.ts';
import { dueOn, isGroup, type Schedule } from '#lib/engine/schedule.ts';
import { parentOn, parentsEver } from '#lib/engine/tree.ts';
import { recountFrom, sameSchedule } from '#lib/engine/unlogged.ts';
import type { Capture, Deriver, News, Scope, SqlValue } from '#lib/sync/types.ts';
import { db } from '../db';
import { entry, habit, occurrence, pause, slot, variant } from '../db/schema';
import { goalsNow } from '../progress';
import { followDue } from '../rollup';
import { createOccurrence, history, keepUncounted, pausesOf, scheduleAt, settleAll, userToday } from '../today';
import type { Marks } from '../worked-out';

/** How the app's marked writes are recorded. A backup's past counts as it did when it was made, as it does where a group starts. */
export const marksOf = (capture: Capture, account: string): Marks => ({
	workedOut: capture.workedOut,
	carried: capture.carried,
	replaced: (write) =>
		capture.replaced(() => {
			// The backup may bring another time zone, and its today.
			const today = userToday(account);
			const out = write();
			keepUncounted(account, today);
			return out;
		})
});

const DAYS = 'occurrence';
/** Cells of a habit that every one of its days is judged by. */
const ALWAYS = ['minimum_counts', 'levels', 'unlogged', 'direction', 'scoring'];

/** A habit's days from one date to another; null: from its first. */
interface Range {
	id: string;
	from: string | null;
	to: string;
}
type Days = Range & Scope;
type HabitRow = typeof habit.$inferSelect;

/** A habit's plan and place, and since when it has had them. */
type Plan = Pick<HabitRow, 'schedule' | 'earlierSchedules' | 'startDate' | 'parentId' | 'earlierParents' | 'away'>;
/** The same, from the columns the table held. */
function planIn(was: News['was']): Plan | null {
	const json = (v: SqlValue) => (v === null ? null : JSON.parse(v as string));
	return was && { schedule: json(was.schedule), earlierSchedules: json(was.earlier_schedules), startDate: was.start_date as string, parentId: was.parent_id as string | null, earlierParents: json(was.earlier_parents), away: json(was.away) };
}
/** How many ids one query names. */
const AT_ONCE = 500;
/** After every day there is. */
const NEVER = '9999-12-31';
/** The first day whose plan or place isn't what it was; null: from its first. */
function firstChange(a: Plan, b: Plan): string | null {
	if (a.startDate !== b.startDate) return null;
	const starts = [a, b].flatMap((p) => [
		...[...(p.earlierSchedules ?? []), ...(p.earlierParents ?? [])].map((e) => addDays(e.until, 1)),
		...(p.away ?? []).flatMap((d) => [d.from, ...(d.until ? [addDays(d.until, 1)] : [])])
	]);
	const at = (p: Plan, date: string) => [p.schedule && scheduleAt(p, date), parentOn(p.parentId, p.earlierParents, date), !!pauseOn(awayAsPauses('', p.away), '', date)];
	const first = [a.startDate, ...new Set(starts)].sort().find((d) => at(a, d).some((v, i) => !sameSchedule(v, at(b, d)[i])));
	return first === a.startDate ? null : (first ?? NEVER);
}

const readHabit = (id: string) => db.select().from(habit).where(eq(habit.id, id)).get();
/** Whether a habit has days of its own to work out: a group's come from the habits in it. */
const hasDays = (h: HabitRow | undefined): h is HabitRow => !!h && h.direction === 'build' && !!h.schedule && !isGroup(h.schedule as Schedule);
const entriesOf = () => db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, occurrence.id));
const inRange = (s: Range) => and(eq(occurrence.habitId, s.id), s.from === null ? undefined : gte(occurrence.date, s.from), lte(occurrence.date, s.to));

/** `today`: the day it is for this account. */
export function daysDeriver(accountId: string, today: () => string): Deriver<Days> {
	function scope(news: News[]): Days[] {
		const now = today();
		const out = new Map<string, Days>();
		// Many days of few habits may have changed.
		const habits = new Map<string, HabitRow | undefined>();
		const habitOf = (id: string) => {
			if (!habits.has(id)) habits.set(id, readHabit(id));
			return habits.get(id);
		};
		const add = (id: string, from: string | null, to: string) => {
			const had = out.get(id);
			const range = had ? { from: from === null || had.from === null ? null : from < had.from ? from : had.from, to: to > had.to ? to : had.to } : { from, to };
			if (had && had.from === range.from && had.to === range.to) return;
			const only = ({ date }: Record<string, unknown>) => (range.from === null || (date as string) >= range.from) && (date as string) <= range.to;
			out.set(id, { table: DAYS, col: 'habit_id', id, ...range, only });
		};
		/** Where a day says when the next one is due, all days after it follow from it. */
		const from = (id: string, date: string | null, to: string) => {
			const h = habitOf(id);
			if (!h) return;
			const plans = date === null || !h.schedule ? [] : [scheduleAt(h, date), h.schedule as Schedule];
			const carries = plans.some((s) => dependsOnHistory(s, date!));
			add(id, date && carries ? (recountFrom(plans[0], date) ?? date) : date, carries ? now : to);
		};
		for (const n of news) {
			const [key] = n.key as string[];
			if (n.table === DAYS) {
				const { habit_id: id, date } = n.ident as { habit_id: string; date: string };
				if (date <= now) from(id, date, date);
			} else if (n.table === 'habit') {
				const [h, was] = [habitOf(key), planIn(n.was)];
				const since = h && was && !n.cells.some((c) => ALWAYS.includes(c)) ? firstChange(was, h) : null;
				// Where it was in a routine and isn't any more, the routine's days come from what is left in it.
				if (!h || n.cells.includes('$parent')) for (const id of parentsEver(was?.parentId ?? null, was?.earlierParents)) from(id, since, now);
				if (!h) add(key, now, now);
				else if (since !== NEVER) from(key, since, now);
			} else if (n.table === 'slot') {
				const v = db.select({ id: slot.variantId }).from(slot).where(eq(slot.id, key)).get()?.id ?? (n.was?.variant_id as string | undefined);
				const its = v && db.select({ id: variant.habitId }).from(variant).where(eq(variant.id, v)).get();
				const first = its && firstUnplanned(its.id);
				if (first) from(its.id, first, now);
			} else if (n.table === 'pause') {
				const p = db.select().from(pause).where(eq(pause.id, key)).get();
				const spans = [p && { id: p.habitId, start: p.start, end: p.end }, n.was && { id: n.was.habit_id as string | null, start: n.was.start as string, end: n.was.end as string }];
				for (const s of spans)
					if (s && s.start <= now)
						for (const id of s.id ? [s.id] : db.select({ id: habit.id }).from(habit).where(eq(habit.direction, 'build')).all().map((h) => h.id)) from(id, s.start, s.end < now ? s.end : now);
			}
		}
		// A routine's days follow from those of the habits in it, as deep as they go: judged anew too, from what was said about them.
		const above = (id: string, seen: string[]): string[] => {
			const h = habitOf(id);
			return parentsEver(h?.parentId ?? null, h?.earlierParents).filter((p) => !seen.includes(p)).flatMap((p) => [p, ...above(p, [...seen, p])]);
		};
		for (const s of [...out.values()]) for (const id of above(s.id, [s.id])) if (hasDays(habitOf(id))) from(id, s.from, s.to);
		return [...out.values()];
	}

	/** The first day of a habit with a log that keeps no plan of its own, so that it is judged by the one in force. */
	const firstUnplanned = (habitId: string) =>
		db
			.select({ date: min(occurrence.date) })
			.from(occurrence)
			.where(and(eq(occurrence.habitId, habitId), isNull(occurrence.goals), exists(entriesOf())))
			.get()!.date;

	/** The rows in a range that hold nothing a person did. Read after the engine has put back what they said. */
	function untouched(s: Range, ...status: ('due' | 'missed')[]): { id: string; date: string }[] {
		return db
			.select({ id: occurrence.id, date: occurrence.date })
			.from(occurrence)
			.where(and(inRange(s), inArray(occurrence.status, status), isNull(occurrence.finishedAt), isNull(occurrence.level), isNull(occurrence.notes), isNull(occurrence.goals), isNull(occurrence.kept), notExists(entriesOf())))
			.all();
	}
	const remove = (rows: { id: string }[]) => rows.forEach(({ id }) => db.delete(occurrence).where(eq(occurrence.id, id)).run());

	/** A habit's days from `from` on are to be settled again: its misses are counted from there, and so are those of the habits that follow it. */
	function unsettle(id: string, from: string | null) {
		const back = from === null ? null : addDays(from, -1);
		const h = readHabit(id)!;
		if (h.settledThrough && (back === null || back < h.settledThrough)) db.update(habit).set({ settledThrough: back }).where(eq(habit.id, id)).run();
	}

	/** The routines in `scopes`, with the habits that are or were in them. */
	function routinesOf(scopes: Range[]) {
		const rows = db.select().from(habit).where(eq(habit.accountId, accountId)).all();
		return scopes.flatMap((s) => {
			const routine = rows.find((h) => h.id === s.id);
			const inside = rows.filter((h) => parentsEver(h.parentId, h.earlierParents).includes(s.id));
			return hasDays(routine) && inside.length ? [{ ...s, routine, inside }] : [];
		});
	}

	/**
	 * A routine has a day where its schedule says so and something inside it was logged, also where Today was never
	 * opened on it here. Written as a miss: the habits inside then say what it was.
	 */
	function addDaysOf({ routine, inside, from, to }: ReturnType<typeof routinesOf>[number], now: string) {
		const acted = db
			.select({ habitId: occurrence.habitId, date: occurrence.date })
			.from(occurrence)
			.where(and(inArray(occurrence.habitId, inside.map((h) => h.id)), inArray(occurrence.status, ['done', 'skipped']), from === null ? undefined : gte(occurrence.date, from), lte(occurrence.date, to)))
			.orderBy(asc(occurrence.date))
			.all();
		const its = new Set(db.select({ date: occurrence.date }).from(occurrence).where(eq(occurrence.habitId, routine.id)).all().map((o) => o.date));
		for (const { habitId, date } of acted) {
			const kid = inside.find((h) => h.id === habitId)!;
			if (its.has(date) || parentOn(kid.parentId, kid.earlierParents, date) !== routine.id || date < routine.startDate) continue;
			const schedule = scheduleAt(routine, date);
			const due = dueOn(schedule, history(routine.id, date), date, followDue(routine.id, schedule, now));
			if (!due) continue;
			const { id } = createOccurrence(accountId, routine.id, due, date);
			its.add(date);
			if (date < now) db.update(occurrence).set({ status: 'missed' }).where(eq(occurrence.id, id)).run();
			unsettle(routine.id, date);
		}
	}

	function run(scopes: Days[]) {
		const now = today();
		// Today was opened here, so what is due today is planned again: someone may have it open.
		const planned = !!db.select({ id: occurrence.id }).from(occurrence).innerJoin(habit, eq(occurrence.habitId, habit.id)).where(and(eq(habit.accountId, accountId), eq(occurrence.date, now))).limit(1).get();
		for (const s of scopes) {
			const h = readHabit(s.id);
			if (!hasDays(h)) continue;
			remove(untouched(s, 'due', 'missed'));
			// Judged anew, from what is in it.
			db.update(occurrence).set({ status: 'due' }).where(and(inRange(s), eq(occurrence.status, 'missed'))).run();
			unsettle(h.id, s.from);
		}
		const routines = routinesOf(scopes);
		// A habit nothing is in any more counts nothing.
		for (const s of scopes) if (hasDays(readHabit(s.id)) && !routines.some((r) => r.id === s.id)) db.update(occurrence).set({ rollup: null }).where(and(inRange(s), isNotNull(occurrence.rollup))).run();
		for (const r of routines) addDaysOf(r, now);
		settleAll(accountId, now, planned);
		// Not enough was done in it: where an untouched day of the routine is no miss, it had no day.
		const pauses = pausesOf(accountId);
		const noMiss = (h: HabitRow, date: string) => h.unlogged === 'ignore' || carriesOver(scheduleAt(h, date), date) || !!pauseOn(pauses, h.id, date);
		const none = routines.map((r) => ({ id: r.id, days: untouched(r, 'missed').filter((d) => noMiss(r.routine, d.date)) }));
		for (const { id, days } of none) if (days.length) (remove(days), unsettle(id, days.map((d) => d.date).sort()[0]));
		if (none.some((n) => n.days.length)) settleAll(accountId, now, planned);
	}

	/** A Done goes with the plan it was done against, so that a plan changed meanwhile on another device doesn't judge it. */
	function complete(rows: Pick<News, 'table' | 'key'>[]) {
		const ids = rows.filter((r) => r.table === DAYS).map((r) => r.key[0] as string);
		const plans = new Map<string, ReturnType<typeof goalsNow>>();
		for (let i = 0; i < ids.length; i += AT_ONCE) {
			const without = db
				.select({ id: occurrence.id, variantId: occurrence.variantId })
				.from(occurrence)
				.where(and(inArray(occurrence.id, ids.slice(i, i + AT_ONCE)), eq(occurrence.status, 'done'), isNull(occurrence.goals), isNotNull(occurrence.variantId)))
				.all();
			for (const { id, variantId } of without as { id: string; variantId: string }[]) {
				if (!plans.has(variantId)) plans.set(variantId, goalsNow(db, variantId));
				const goals = plans.get(variantId)!;
				if (Object.keys(goals).length) db.update(occurrence).set({ goals }).where(eq(occurrence.id, id)).run();
			}
		}
	}

	return { complete, scope, run };
}
