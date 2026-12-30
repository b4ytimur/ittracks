// The days that follow from what people did, worked out again with the app's own rules (today.ts,
// rollup.ts) after a change here or a merge. Every device runs this for the same rows, so they end with
// the same days without sending them: what is done, missed and skipped, and the days of groups and routines.
import { and, eq, exists, gte, inArray, isNotNull, isNull, lt, lte, min, ne, notExists, or, sql } from 'drizzle-orm';
import { addDays } from '#lib/engine/dates.ts';
import { dependsOnHistory } from '#lib/engine/backfill.ts';
import { awayAsPauses, pauseOn } from '#lib/engine/pause.ts';
import { dueOn, isFollow, isGroup, type Done, type ParentDue, type Schedule } from '#lib/engine/schedule.ts';
import { parentOn, parentsEver } from '#lib/engine/tree.ts';
import { recountFromOver, sameSchedule, scheduleSpans } from '#lib/engine/unlogged.ts';
import type { Capture, Deriver, News, Scope, SqlValue } from '#lib/sync/types.ts';
import { chunks, IDS } from '../chunks';
import { db } from '../db';
import { entry, habit, occurrence, pause, slot, variant } from '../db/schema';
import { goalsNow } from '../progress';
import { followDue, FOR_NOTE, isRoutine, noMiss } from '../rollup';
import { createOccurrence, followersOf, judgeOver, keepUncounted, pausesOf, scheduleAt, settleAll, syncTree, userToday } from '../today';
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

/**
 * A day someone logged a routine on though its plan had none: only they brought it there, and how it went follows from
 * the habits inside, so nothing on it would say it was theirs. It keeps the plan it had, which is none, and that does.
 * `ids`: of these days only.
 */
export function keepDaysOff(ids?: string[]) {
	const off = (of?: string[]) =>
		db
			.select({ id: occurrence.id, habitId: occurrence.habitId, date: occurrence.date })
			.from(occurrence)
			// One that is there for its note alone was logged by nobody.
			.where(and(eq(occurrence.extra, true), isNull(occurrence.goals), or(ne(occurrence.status, 'due'), isNull(occurrence.notes), isNotNull(occurrence.rollup)), of && inArray(occurrence.id, of)))
			.all();
	const days = ids ? chunks(ids, IDS).flatMap((of) => off(of)) : off();
	for (const { id, habitId, date } of days) if (isRoutine(habitId, date)) db.update(occurrence).set({ goals: {} }).where(eq(occurrence.id, id)).run();
}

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
/** How often a routine's days are looked at again. Nearly always once is enough. */
const MOST_ROUNDS = 100;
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

/** All that is reached from a habit, one step after the other. */
function reached(id: string, next: (id: string) => string[]): string[] {
	const seen = new Set([id]);
	for (const at of seen) for (const n of next(at)) seen.add(n);
	return [...seen].slice(1);
}

const readHabit = (id: string) => db.select().from(habit).where(eq(habit.id, id)).get();
/** Whether a habit has days of its own to work out: a group's come from the habits in it. */
const hasDays = (h: HabitRow | undefined): h is HabitRow => !!h && h.direction === 'build' && !!h.schedule && !isGroup(h.schedule as Schedule);
const entriesOf = () => db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, occurrence.id));
const inRange = (s: Range) => and(eq(occurrence.habitId, s.id), s.from === null ? undefined : gte(occurrence.date, s.from), lte(occurrence.date, s.to));

/** `today`: the day it is for this account. */
export function daysDeriver(accountId: string, today: () => string): Deriver<Days> {
	function scope(news: News[] | 'all'): Days[] {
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
		/**
		 * Where a day says when the next one is due, all days after it follow from it, and those before it in a week or month
		 * that is counted as one. `was`: the plan until now, which may have counted it so.
		 */
		const from = (id: string, date: string | null, to: string, was: Plan | null = null) => {
			const h = habitOf(id);
			if (!h) return;
			const plans = date === null ? [] : [h, was].filter((p) => !!p?.schedule) as Plan[];
			const carries = plans.some((p) => scheduleSpans(p.schedule as Schedule, p.earlierSchedules, date!, NEVER).some((s) => dependsOnHistory(s.schedule, date!)));
			add(id, plans.reduce((first, p) => {
				const at = recountFromOver(p.schedule as Schedule, p.earlierSchedules, date!);
				return at && at < first! ? at : first;
			}, date), carries ? now : to);
		};
		if (news === 'all') {
			for (const { id } of db.select({ id: habit.id }).from(habit).where(eq(habit.accountId, accountId)).all()) if (hasDays(habitOf(id))) add(id, null, now);
			return [...out.values()];
		}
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
				else if (since !== NEVER) from(key, since, now, was);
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
		// A routine's days follow from those of the habits in it, as deep as they go, and those of the habits that follow it from
		// its own: judged anew too, from what was said about them.
		const above = (id: string) => parentsEver(habitOf(id)?.parentId ?? null, habitOf(id)?.earlierParents);
		const below = (id: string) => followersOf(id).map((f) => f.id);
		for (const next of [above, below]) for (const s of [...out.values()]) for (const id of reached(s.id, next)) if (hasDays(habitOf(id))) from(id, s.from, s.to);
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
	function untouched(s: Range): { id: string }[] {
		return db
			.select({ id: occurrence.id })
			.from(occurrence)
			.where(and(inRange(s), inArray(occurrence.status, ['due', 'missed']), isNull(occurrence.finishedAt), isNull(occurrence.level), isNull(occurrence.notes), isNull(occurrence.goals), isNull(occurrence.kept), notExists(entriesOf())))
			.all();
	}
	const remove = (rows: { id: string }[]) => {
		for (const some of chunks(rows, IDS)) db.delete(occurrence).where(inArray(occurrence.id, some.map((r) => r.id))).run();
	};

	/** A habit's days from `from` on are to be settled again: its misses are counted from there, and so are those of the habits that follow it. */
	function unsettle(id: string, from: string | null) {
		const back = from === null ? null : addDays(from, -1);
		const h = readHabit(id)!;
		if (h.settledThrough && (back === null || back < h.settledThrough)) db.update(habit).set({ settledThrough: back }).where(eq(habit.id, id)).run();
	}

	/** The days in a range are judged anew, from what is in them. */
	function anew(s: Range, now: string) {
		remove(untouched(s));
		db.update(occurrence).set({ status: 'due' }).where(and(inRange(s), eq(occurrence.status, 'missed'))).run();
		unsettle(s.id, s.from);
		judgeOver(accountId, s.id, now);
	}

	const daysOf = (id: string) =>
		new Map(
			db
				.select({ date: occurrence.date, status: occurrence.status, variantId: occurrence.variantId, extra: occurrence.extra })
				.from(occurrence)
				.where(eq(occurrence.habitId, id))
				.all()
				.map((o) => [o.date, o])
		);

	/** A routine in `scopes`, with the habits that are or were in it. */
	interface RoutineDays extends Range {
		routine: HabitRow;
		inside: HabitRow[];
		variants: Set<string>;
		/** Its days people said something about: they stay. */
		said: Set<string>;
		/** Those of them someone marked done or skipped. */
		marked: Set<string>;
		/** What its days turned out to be, by what is in them; null: neither done nor skipped. */
		judged: Map<string, Done['status'] | null>;
	}
	function routinesOf(scopes: Range[]): RoutineDays[] {
		const rows = db.select().from(habit).where(eq(habit.accountId, accountId)).all();
		return scopes.flatMap((s) => {
			const routine = rows.find((h) => h.id === s.id);
			const inside = rows.filter((h) => parentsEver(h.parentId, h.earlierParents).includes(s.id));
			if (!hasDays(routine) || !inside.length) return [];
			const variants = new Set(db.select({ id: variant.id }).from(variant).where(eq(variant.habitId, s.id)).all().map((v) => v.id));
			const its = daysOf(s.id);
			const marked = new Set([...its].filter(([, d]) => d.status === 'done' || d.status === 'skipped').map(([date]) => date));
			return [{ ...s, routine, inside, variants, said: new Set(its.keys()), marked, judged: new Map() }];
		});
	}

	/** The days in its range on which something in a routine was done or skipped. */
	function actedIn({ routine, inside, from, to }: RoutineDays): Set<string> {
		const kids = new Map(inside.map((h) => [h.id, h]));
		const first = from === null || from < routine.startDate ? routine.startDate : from;
		return new Set(
			db
				.select({ habitId: occurrence.habitId, date: occurrence.date })
				.from(occurrence)
				.where(and(inArray(occurrence.habitId, [...kids.keys()]), inArray(occurrence.status, ['done', 'skipped']), gte(occurrence.date, first), lte(occurrence.date, to)))
				.all()
				.filter(({ habitId, date }) => parentOn(kids.get(habitId)!.parentId, kids.get(habitId)!.earlierParents, date) === routine.id)
				.map((o) => o.date)
		);
	}

	/**
	 * A routine has a day where its schedule says so and something inside it was logged, also where Today was never
	 * opened on it here. Where the schedule goes by what was done before (twice a week), that follows from the days
	 * before it, all of them as they count: one not judged yet is taken for done. Returns the days it lacks, and those
	 * it has and shouldn't.
	 */
	function wrongDays(r: RoutineDays, now: string) {
		const [its, acted] = [daysOf(r.id), actedIn(r)];
		const [add, out]: [Map<string, string | null>, string[]] = [new Map(), []];
		const before: Done[] = [];
		let parentDue: ParentDue | undefined;
		for (const date of [...new Set([...its.keys(), ...acted])].sort()) {
			let day = its.get(date);
			const schedule = scheduleAt(r.routine, date);
			// A miss is written by settling, where one is due.
			if (acted.has(date) && !r.said.has(date) && day?.status !== 'missed') {
				const due = dueOn(schedule, before, date, isFollow(schedule) ? (parentDue ??= followDue(r.id, schedule, now)) : undefined);
				const planned = due ? { date, status: 'due' as const, variantId: r.variants.has(due) ? due : null, extra: false } : undefined;
				if (day?.variantId !== planned?.variantId) {
					if (day) out.push(date);
					// One that was judged and went: what was logged in it wasn't enough.
					if (planned && (day || r.judged.get(date) !== null)) add.set(date, planned.variantId);
					day = planned;
				}
			}
			if (!day) continue;
			const status = day.status === 'due' && acted.has(date) ? (r.judged.has(date) ? r.judged.get(date)! : 'done') : day.status;
			if (status === 'done' || status === 'skipped') before.push({ ...day, status });
		}
		return { add, out };
	}

	/**
	 * A past day of a routine that someone marked, where what is in it isn't enough, is open again: that is how it ended where
	 * something in it was taken back the same day. One that can be no miss goes with that (see syncRoutine).
	 */
	function reopen({ id, routine, marked }: RoutineDays, now: string): boolean {
		const [its, pauses] = [daysOf(id), pausesOf(accountId)];
		const open = [...marked].filter((date) => date < now && its.get(date)?.status === 'missed' && (its.get(date)!.extra || noMiss(routine, date, pauses)));
		for (const dates of chunks(open, IDS)) db.update(occurrence).set({ status: 'due' }).where(and(eq(occurrence.habitId, id), inArray(occurrence.date, dates))).run();
		return open.length > 0;
	}

	/** Has the routines in `scopes` have the days they should, and settles the past. */
	function settleWith(scopes: Range[], now: string) {
		const routines = routinesOf(scopes);
		// A habit nothing is in any more counts nothing.
		for (const s of scopes) if (hasDays(readHabit(s.id)) && !routines.some((r) => r.id === s.id)) db.update(occurrence).set({ rollup: null }).where(and(inRange(s), isNotNull(occurrence.rollup))).run();
		// Settling judges the days, and what a day turned out to be can move those after it. Each round has the first wrong one right.
		for (let round = 0; round < MOST_ROUNDS; round++) {
			let right = true;
			for (const r of routines) {
				const { add, out } = wrongDays(r, now);
				const first = [...add.keys(), ...out].sort()[0];
				if (!first) continue;
				right = false;
				const from = recountFromOver(r.routine.schedule as Schedule, r.routine.earlierSchedules, first) ?? first;
				if (round) for (const id of [r.id, ...reached(r.id, (id) => followersOf(id).map((f) => f.id))]) anew({ id, from, to: now }, now);
				for (const dates of chunks(out, IDS)) db.delete(occurrence).where(and(eq(occurrence.habitId, r.id), inArray(occurrence.date, dates))).run();
				for (const [date, variantId] of add) createOccurrence(accountId, r.id, variantId, date);
			}
			if (round && right) return;
			const open = routines.map((r) => [r, [...daysOf(r.id).keys()]] as const);
			settleAll(accountId, now);
			if (routines.filter((r) => reopen(r, now)).length) syncTree(accountId, now);
			for (const [r, dates] of open) {
				const its = daysOf(r.id);
				for (const date of dates) {
					const status = its.get(date)?.status;
					r.judged.set(date, status === 'done' || status === 'skipped' ? status : null);
				}
			}
		}
	}

	/**
	 * A note changes nothing about how a routine's day counts, so the notes on its past days wait while they are worked
	 * out: what was done in it, and its plan, say what a day was. Returns them as they were.
	 */
	function takeNotes(scopes: Range[], now: string) {
		const noted = routinesOf(scopes).flatMap((s) => db.select().from(occurrence).where(and(inRange(s), lt(occurrence.date, now), isNotNull(occurrence.notes))).all());
		for (const some of chunks(noted, IDS)) db.update(occurrence).set({ notes: null }).where(inArray(occurrence.id, some.map((r) => r.id))).run();
		return noted;
	}
	/** Puts them back: on the day as it came out, or on one that is there for its note alone. Says whether one is still to be judged. */
	function putBack(noted: ReturnType<typeof takeNotes>): boolean {
		if (!noted.length) return false;
		const pauses = pausesOf(accountId);
		const put = db
			.update(occurrence)
			.set({ notes: sql`${sql.placeholder('notes')}` })
			.where(and(eq(occurrence.habitId, sql.placeholder('habitId')), eq(occurrence.date, sql.placeholder('date'))))
			.prepare();
		let open = false;
		for (const was of noted) {
			if (put.run({ notes: was.notes, habitId: was.habitId, date: was.date }).changes) continue;
			const off = was.extra || noMiss(readHabit(was.habitId)!, was.date, pauses, true);
			db.insert(occurrence).values({ ...was, ...FOR_NOTE, extra: off }).run();
			if (off) continue;
			// Of a routine that ignores days nobody logged, which this one isn't: due then, so are the habits that follow it.
			for (const id of reached(was.habitId, (id) => followersOf(id).map((f) => f.id))) unsettle(id, was.date);
			open = true;
		}
		return open;
	}

	function run(scopes: Days[]) {
		const now = today();
		// Today was opened here, so what is due today is planned again: someone may have it open.
		const planned = !!db.select({ id: occurrence.id }).from(occurrence).innerJoin(habit, eq(occurrence.habitId, habit.id)).where(and(eq(habit.accountId, accountId), eq(occurrence.date, now))).limit(1).get();
		const noted = takeNotes(scopes, now);
		for (const s of scopes) if (hasDays(readHabit(s.id))) anew(s, now);
		// The past first, up to what the habits in a routine say of its days: what is due today can hang on it (twice a week,
		// or a routine someone logged today, on a day off).
		settleWith(scopes, now);
		if (putBack(noted)) settleAll(accountId, now);
		if (planned) settleAll(accountId, now, true);
	}

	/** A Done goes with the plan it was done against, so that a plan changed meanwhile on another device doesn't judge it. */
	function complete(rows: Pick<News, 'table' | 'key'>[]) {
		const ids = rows.filter((r) => r.table === DAYS).map((r) => r.key[0] as string);
		keepDaysOff(ids);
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
