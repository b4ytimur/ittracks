// Turns Schedules into today's Occurrences, and gathers what the Today screen shows.
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, like, lt, lte, max, notExists, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { chunks, IDS, ROWS } from './chunks';
import { db } from './db';
import { whileUnchanged } from './db/unchanged';
import {
	craving,
	entry,
	prepTick,
	habit,
	metric,
	occurrence,
	pause,
	slip,
	slot,
	tag,
	task,
	taskTag,
	variant
} from './db/schema';
import { dueOn, historyOn, isFollow, isGroup, isPhases, nextInRotation, phaseSpans, planOn, rollupRuleOf, type Done, type ParentDue, type Phases, type Schedule } from '#lib/engine/schedule.ts';
import { actedInside, followDue, leftForNote, markedBy, noMiss, parentDueFor, syncParents } from './rollup';
import { depthOf, parentOn, parentsEver } from '#lib/engine/tree.ts';
import { areaOn } from '#lib/engine/dated.ts';
import { pickTask, seededTie, type Candidate, type FillRule } from '#lib/engine/fill.ts';
import {
	daysSinceSlip,
	describeStreak,
	longestRun,
	streak,
	type Level,
	type StreakRule
} from '#lib/engine/streak.ts';
import { orderByCue } from '#lib/engine/stack.ts';
import { topTriggers, type Trigger } from '#lib/engine/triggers.ts';
import { addDays, weekStart } from '#lib/engine/dates.ts';
import { brokenIn, hoursOn, nextDrop, openOn, periodOn, roomOn, usedIn, withinStreak, type Broken, type Hours } from '#lib/engine/limit.ts';
import { hitsInARow, raise, type Progression, type RaiseLine } from '#lib/engine/progression.ts';
import { numbersAt, placesAt, setsAt } from '#lib/engine/levels.ts';
import type { LogButton } from '#lib/log/usual.ts';
import { DEFAULT_TRIGGERS, type ScheduleForm } from '#lib/forms.ts';
import { optionName } from '#lib/options.ts';
import { identitiesByHabit } from './repo/identities';
import { getGroups, getSettings } from './settings';
import { slipAsks } from './slip-habit';
import type { MomentOn } from '#lib/engine/moments.ts';
import { momentsFor } from './moments';
import { asksEarly, cueClock, dayOrder, timeIn, todayIn, type AsksEarly } from '#lib/engine/day.ts';

// Pure clock helpers, kept importable from here.
export { timeIn, todayIn } from '#lib/engine/day.ts';
import { awayAsPauses, awayOnToo, pauseOn, type Pause } from '#lib/engine/pause.ts';
import { carriesOver, lastTimeFor } from '#lib/engine/backfill.ts';
import { missedDaysOver, recountFrom, recountFromOver, scheduleOn, type EarlierSchedule, type Unlogged } from '#lib/engine/unlogged.ts';
import { habitStats, type HabitStats } from '#lib/engine/stats.ts';
import { counts } from '#lib/engine/scoring.ts';
import { lastValue } from './last-value';
import type { Progress } from '#lib/engine/progress.ts';
import { finishAs, keepLevel, levelReached, progressFor, shortOfTarget, stepsOf, timedFor, verdictsFor, type Timed } from './progress';
import { isTick } from '#lib/engine/groups.ts';
import { asPlan } from '#lib/row-note.ts';
import { KIND, setsIn, withoutKind } from '#lib/set-kind.ts';
import { TURN, withTurn } from '#lib/set-turn.ts';
import { isStep, place, slotOfPath, type Position } from '#lib/engine/parts.ts';
import { partIdsIn, positionsOf } from './positions';
import { occurrenceIdOf } from './ids';
import { dayNow } from './clock';
import { worksOut } from './worked-out';
import { byName } from './db/order';
import { startedEarlyOn } from './core/events';

/** What one habit asks by before a log hours ahead of its time; null when it doesn't ask. */
export function earlyOf(accountId: string, habitId: string): AsksEarly | null {
	const timed = (id: string) => db.select({ cue: habit.cue, parentId: habit.parentId }).from(habit).where(and(eq(habit.id, id), eq(habit.accountId, accountId))).get();
	const h = timed(habitId);
	const s = getSettings(accountId);
	return h ? asksEarly(h, timed, s.ranges, s.dayStart) : null;
}

/** Today for an account: its time zone (from the browser, else saved) and day start. */
export function userToday(accountId: string, tz?: string | undefined): string {
	const s = getSettings(accountId);
	return dayNow(tz || s.timeZone, s.dayStart ?? '00:00');
}

/** Every pause of an account: vacations, those of one habit, and the days habits were in the archive. */
export function pausesOf(accountId: string): Pause[] {
	return [
		...db.select({ habitId: pause.habitId, start: pause.start, end: pause.end }).from(pause).where(eq(pause.accountId, accountId)).all(),
		...awayDays(eq(habit.accountId, accountId))
	];
}

function pausesForHabit(accountId: string, habitId: string): Pause[] {
	return [
		...db
			.select({ habitId: pause.habitId, start: pause.start, end: pause.end })
			.from(pause)
			.where(and(eq(pause.accountId, accountId), or(isNull(pause.habitId), eq(pause.habitId, habitId))))
			.all(),
		...awayDays(eq(habit.id, habitId))
	];
}

/** The days habits were in the archive. Not a routine's that others still follow: its days go on for them. */
function awayDays(which: SQL): Pause[] {
	const kid = alias(habit, 'kid');
	const followed = db.select({ id: kid.id }).from(kid).where(and(eq(kid.parentId, habit.id), sql`json_extract(${kid.schedule}, '$.kind') = 'follow'`));
	return db
		.select({ id: habit.id, away: habit.away })
		.from(habit)
		.where(and(which, isNotNull(habit.away), notExists(followed)))
		.all()
		.flatMap((h) => awayAsPauses(h.id, h.away));
}

/** Library Tasks as Fill-rule candidates: their Tags and when each was last done. */
export function candidates(accountId: string): Candidate[] {
	const tasks = db
		.select({ id: task.id })
		.from(task)
		.where(and(eq(task.accountId, accountId), isNull(task.parentTaskId)))
		.all();
	if (!tasks.length) return [];
	const ids = tasks.map((t) => t.id);
	const tags = db
		.select({ taskId: taskTag.taskId, name: tag.name, level: taskTag.level })
		.from(taskTag)
		.innerJoin(tag, eq(taskTag.tagId, tag.id))
		.where(inArray(taskTag.taskId, ids))
		.all();
	const last = db
		.select({ taskId: entry.taskId, date: max(occurrence.date) })
		.from(entry)
		.innerJoin(occurrence, eq(entry.occurrenceId, occurrence.id))
		.where(and(inArray(entry.taskId, ids), eq(occurrence.status, 'done')))
		.groupBy(entry.taskId)
		.all();
	return ids.map((id) => ({
		id,
		tags: Object.fromEntries(tags.filter((t) => t.taskId === id).map((t) => [t.name, t.level])),
		lastDone: last.find((l) => l.taskId === id)?.date ?? null
	}));
}

/**
 * What a Variant's picks are made from: its Slots, the Library and the Tag groupings. Loaded once, it
 * picks for any number of days in date order (see fillMisses).
 */
function pickerFor(accountId: string, variantId: string): (day: { habitId: string; date: string }) => Record<string, string> {
	const slots = db
		.select()
		.from(slot)
		.where(eq(slot.variantId, variantId))
		.orderBy(asc(slot.sortOrder))
		.all();
	if (!slots.some((s) => s.fillRule)) return () => ({});
	const pool = candidates(accountId);
	const { rank } = getGroups(accountId);
	return (day) => {
		const used = new Set(slots.map((s) => s.taskId).filter((x): x is string => !!x));
		const picks: Record<string, string> = {};
		for (const s of slots) {
			if (!s.fillRule) continue;
			const id = pickTask(s.fillRule as FillRule, pool, rank, used, seededTie(`${day.habitId}|${day.date}|${s.id}`));
			if (id) {
				picks[s.id] = id;
				used.add(id);
				// Days picked in a row (the missed days caught up at once) take turns: a Task picked for a day is the most
				// recent for the next, as it would be had that day been logged.
				const c = pool.find((x) => x.id === id);
				if (c && (c.lastDone ?? '') < day.date) c.lastDone = day.date;
			}
		}
		return picks;
	};
}

/**
 * Pick Tasks for every open Slot of a Variant, never repeating a Task within it. Ties are broken by the
 * habit, the day and the Slot, so two copies of the same data pick alike.
 */
export function pickForVariant(accountId: string, variantId: string, day: { habitId: string; date: string }): Record<string, string> {
	return pickerFor(accountId, variantId)(day);
}

/** What was done or skipped before a date, for the schedule. */
export function history(habitId: string, before: string): Done[] {
	return db
		.select({ date: occurrence.date, variantId: occurrence.variantId, status: occurrence.status, extra: occurrence.extra })
		.from(occurrence)
		.where(and(eq(occurrence.habitId, habitId), lt(occurrence.date, before)))
		.all()
		.filter((o): o is Done & { extra: boolean } => o.status === 'done' || o.status === 'skipped');
}

/** What settling needs to know about a habit. */
interface Settling {
	id: string;
	accountId: string;
	startDate: string;
	unlogged: Unlogged;
	settledThrough: string | null;
	earlierSchedules: EarlierSchedule[] | null;
}

const settlingOf = (habitId: string): Settling | undefined =>
	db
		.select({
			id: habit.id,
			accountId: habit.accountId,
			startDate: habit.startDate,
			unlogged: habit.unlogged,
			settledThrough: habit.settledThrough,
			earlierSchedules: habit.earlierSchedules
		})
		.from(habit)
		.where(eq(habit.id, habitId))
		.get();

/** The schedule a habit had on a day: an earlier one for days before an edit that applied from then on. */
export const scheduleAt = (h: { schedule: unknown; earlierSchedules: EarlierSchedule[] | null }, date: string): Schedule =>
	scheduleOn(h.schedule as Schedule, h.earlierSchedules, date);

const hasEntries = (id: string) => !!db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, id)).get();

/**
 * A log opened on a day the habit isn't due (an extra) with nothing in it yet: no value, no note, nothing done inside a
 * routine. It is no day of the habit until something is logged, so Today keeps the habit under Not due today; a day
 * that ends with it so goes away (settlePast).
 */
export const emptyExtra = (o: { id: string; status: string; extra: boolean; notes: string | null; rollup?: { done: number } | null }) =>
	o.extra && o.status === 'due' && !o.notes && !o.rollup?.done && !hasEntries(o.id);

/** For a habit that follows its parent now or did before: what the parent had due each day. */
function followsAt(h: Pick<Settling, 'id' | 'earlierSchedules'>, schedule: unknown, today: string): ParentDue | undefined {
	const follows = isFollow(schedule as Schedule) || !!h.earlierSchedules?.some((e) => isFollow(e.schedule));
	return follows ? parentDueFor(h.id, today) : undefined;
}

/**
 * Past logs with something in them are judged by the habit's rule once their day is over: a
 * log left open is done when it counts and missed when it falls short, and so is a finished
 * one that falls short. Their values stay either way. One left open has the level it reached
 * from then on, as Finish gives it. Rows of days settled before are left.
 */
function judgeEnded(h: Settling, today: string, paused: (d: string) => boolean) {
	const rows = db
		.select({ id: occurrence.id, status: occurrence.status, date: occurrence.date })
		.from(occurrence)
		.where(
			and(
				eq(occurrence.habitId, h.id),
				lt(occurrence.date, today),
				h.settledThrough
					? or(eq(occurrence.status, 'due'), and(eq(occurrence.status, 'done'), gt(occurrence.date, h.settledThrough)))
					: inArray(occurrence.status, ['due', 'done'])
			)
		)
		.all();
	judge(rows, paused);
}

/** The same for one habit on its own, before any is settled: the routine it is in settles first, and asks what was done in it. */
export function judgeOver(accountId: string, habitId: string, today: string) {
	const [h, pauses] = [settlingOf(habitId), pausesForHabit(accountId, habitId)];
	if (h) judgeEnded(h, today, (d) => !!pauseOn(pauses, habitId, d));
}

/** Days that are over, by what is logged in them. One with nothing in it is left. */
function judge(rows: { id: string; date: string; status: string }[], paused: (d: string) => boolean) {
	if (!rows.length) return;
	const v = verdictsFor(rows.map((o) => o.id));
	const toDone = rows.filter((o) => o.status !== 'done' && v.has(o.id) && v.get(o.id) !== 'short').map((o) => o.id);
	const short = rows.filter((o) => v.get(o.id) === 'short');
	// On a paused day nothing was due, so a log that falls short counts neither way.
	const toSkipped = short.filter((o) => paused(o.date)).map((o) => o.id);
	const toMissed = short.filter((o) => o.status !== 'missed' && !paused(o.date)).map((o) => o.id);
	if (toDone.length) db.update(occurrence).set({ status: 'done' }).where(inArray(occurrence.id, toDone)).run();
	for (const id of toDone) keepLevel(id);
	if (toMissed.length) db.update(occurrence).set({ status: 'missed', finishedAt: null }).where(inArray(occurrence.id, toMissed)).run();
	if (toSkipped.length) db.update(occurrence).set({ status: 'skipped', finishedAt: null }).where(inArray(occurrence.id, toSkipped)).run();
}

/**
 * Judge logs again by their habit's rule, after the rule changed: a past log with something in it is done when it
 * counts and missed when it falls short. `before` limits it to days that are over.
 */
export const rejudge = worksOut(function rejudge(accountId: string, habitId: string, before: string) {
	const rows = db
		.select({ id: occurrence.id, status: occurrence.status, date: occurrence.date })
		.from(occurrence)
		.where(and(eq(occurrence.habitId, habitId), lt(occurrence.date, before), inArray(occurrence.status, ['done', 'missed'])))
		.all();
	const pauses = pausesForHabit(accountId, habitId);
	judge(rows, (d) => !!pauseOn(pauses, habitId, d));
});

/**
 * Misses are counted again: those with nothing in them go. One with only a note in it is open again, so that it is
 * judged like any other day when its habit settles next.
 */
export function dropMisses(where: SQL | undefined, q: Pick<typeof db, 'select' | 'update' | 'delete'> = db) {
	const rows = q
		.select({ id: occurrence.id, notes: occurrence.notes })
		.from(occurrence)
		.where(and(eq(occurrence.status, 'missed'), where))
		.all()
		.filter((o) => !hasEntries(o.id));
	const [noted, empty] = [rows.filter((o) => o.notes), rows.filter((o) => !o.notes)].map((l) => l.map((o) => o.id));
	if (empty.length) q.delete(occurrence).where(inArray(occurrence.id, empty)).run();
	if (noted.length) q.update(occurrence).set({ status: 'due' }).where(inArray(occurrence.id, noted)).run();
}

/**
 * Today is a day that was settled as over already: it was opened on the next date, then "still Friday for you", a later
 * day start or another time zone took it back. What settling wrote on it is no longer so. A miss, and a day only
 * settling called done from a part of its target, are open again; a day opened after it with nothing in it goes. The
 * misses of a week or a waiting rotation that ended with it are counted again when it ends. The level settling gave a
 * day goes too, so that the day counts toward its Target again; one picked before is not told apart from it.
 */
function dayCameBack(h: Settling, schedule: ScheduleForm, today: string) {
	if (!h.settledThrough || h.settledThrough < today) return;
	const from = recountFrom(scheduleOn(schedule as Schedule, h.earlierSchedules, today), today) ?? today;
	const rows = db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, notes: occurrence.notes, finishedAt: occurrence.finishedAt })
		.from(occurrence)
		.where(and(eq(occurrence.habitId, h.id), gte(occurrence.date, from)))
		.all();
	const untouched = (r: (typeof rows)[number]) => !r.notes && !hasEntries(r.id);
	const gone = rows.filter((r) => untouched(r) && (r.date > today ? r.status === 'due' || r.status === 'missed' : from < today && r.status === 'missed')).map((r) => r.id);
	const open = rows.filter((r) => r.date === today && !gone.includes(r.id) && (r.status === 'missed' || (r.status === 'done' && !r.finishedAt))).map((r) => r.id);
	if (gone.length) db.delete(occurrence).where(inArray(occurrence.id, gone)).run();
	const levelled = rows.filter((r) => r.status === 'done' && open.includes(r.id) && levelReached(r.id) !== undefined).map((r) => r.id);
	if (levelled.length) db.update(occurrence).set({ level: null }).where(inArray(occurrence.id, levelled)).run();
	if (open.length) db.update(occurrence).set({ status: 'due', finishedAt: null }).where(inArray(occurrence.id, open)).run();
	h.settledThrough = addDays(from, -1);
	db.update(habit).set({ settledThrough: h.settledThrough }).where(eq(habit.id, h.id)).run();
}

/**
 * Settle past days. A due Occurrence that was never acted on becomes missed, and so does a
 * due day the app was never opened on (see engine/unlogged.ts), unless the habit is set to
 * ignore days you don't log: then an untouched day simply goes away. A waiting rotation and
 * a frequency target carry over to the next day, so their leftover due rows go away, and
 * their misses are counted per missed session instead.
 */
function settlePast(h: Settling, schedule: ScheduleForm, today: string, pauses: Pause[]) {
	// A group's days are written from the habits inside it (see rollup.ts), never settled here.
	if (isGroup(schedule)) return;
	const habitId = h.id;
	const pd = followsAt(h, schedule, today);
	dayCameBack(h, schedule, today);
	judgeEnded(h, today, (d) => !!pauseOn(pauses, habitId, d));
	const stale = and(
		eq(occurrence.habitId, habitId),
		eq(occurrence.status, 'due'),
		lt(occurrence.date, today)
	);
	// Logs with something in them were judged above, so what is still due here is untouched.
	// A day in a pause was never due. One whose plan carries over (a weekly target, a waiting
	// rotation) was never missed on its own. Both go away. Each day by the plan it had, since
	// phases and edits change it.
	const left = db.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, notes: occurrence.notes, extra: occurrence.extra, rollup: occurrence.rollup }).from(occurrence).where(stale).all();
	// A routine's day that would go while something in it was done or skipped: that says what it was (see syncRoutine). One
	// that is left for its note alone was judged already.
	const acted = left.length ? actedInside(habitId, left.map((o) => o.date)) : new Set<string>();
	const asks = left.filter((o) => acted.has(o.date) && (o.extra ? !leftForNote(o) : noMiss({ ...h, schedule }, o.date, pauses, !!o.notes))).map((o) => o.id);
	const carried = left.filter((o) => !asks.includes(o.id) && (pauseOn(pauses, habitId, o.date) || carriesOver(scheduleOn(schedule as Schedule, h.earlierSchedules, o.date), o.date)));
	const notDue = carried.filter((o) => o.notes).map((o) => o.id);
	const over = carried.filter((o) => !o.notes).map((o) => o.id);
	if (over.length) db.delete(occurrence).where(inArray(occurrence.id, over)).run();

	// A day the schedule never planned (a past day opened to log by hand, a rotation
	// started early) that was left without a log goes away instead of counting as a miss.
	// With unlogged days ignored, so does any due day left untouched.
	let logged: Done[] | undefined;
	const before = (date: string) => (logged ??= history(habitId, today)).filter((d) => d.date < date);
	const unplanned = db
		.select({ id: occurrence.id, date: occurrence.date, notes: occurrence.notes })
		.from(occurrence)
		.where(and(stale, notExists(db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, occurrence.id)))))
		.all()
		.filter(
			(o) =>
				![...notDue, ...asks].includes(o.id) &&
				((h.unlogged === 'ignore' && !o.notes) || !dueOn(scheduleOn(schedule as Schedule, h.earlierSchedules, o.date), before(o.date), o.date, pd))
		);
	notDue.push(...unplanned.filter((o) => o.notes).map((o) => o.id));
	const gone = unplanned.filter((o) => !o.notes).map((o) => o.id);
	if (gone.length) db.delete(occurrence).where(inArray(occurrence.id, gone)).run();
	// A note is never thrown away: its day stays open with it, as a day the habit wasn't due, and counts as nothing.
	if (notDue.length) db.update(occurrence).set({ extra: true }).where(inArray(occurrence.id, notDue)).run();
	const open = [...notDue, ...asks];
	db.update(occurrence).set({ status: 'missed', extra: false }).where(open.length ? and(stale, notInArray(occurrence.id, open)) : stale).run();
	if (pd) markExtras(h, schedule, today, pauses, pd);
	const yesterday = addDays(today, -1);
	const first = h.unlogged === 'missed' ? fillMisses(h, schedule, yesterday, pauses, asks, pd) : null;
	if (!h.settledThrough || h.settledThrough < yesterday) {
		db.update(habit).set({ settledThrough: yesterday }).where(eq(habit.id, habitId)).run();
		// Its days from here on are settled now: the habits that follow it count theirs again from here. The misses of a
		// week or month that ended lie further back.
		const next = h.settledThrough && addDays(h.settledThrough, 1);
		recountFollowers(habitId, next && first && first < next ? first : next, today);
	}
}

/**
 * For a habit that follows its parent: a day it was logged on counts as planned when the parent
 * had it due that day (it may have been logged before the parent's day was), and a done or skipped
 * day the parent no longer has due is an extra. Days of an earlier plan of its own, and paused
 * days, are left as they are.
 */
function markExtras(h: Settling, schedule: ScheduleForm, today: string, pauses: Pause[], pd: ParentDue) {
	const rows = db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, extra: occurrence.extra })
		.from(occurrence)
		.where(and(eq(occurrence.habitId, h.id), lte(occurrence.date, today)))
		.all();
	const planned: string[] = [];
	const extras: string[] = [];
	for (const r of rows) {
		const s = scheduleOn(schedule as Schedule, h.earlierSchedules, r.date);
		if (!isFollow(s) || pauseOn(pauses, h.id, r.date)) continue;
		const due = !!dueOn(s, [], r.date, pd);
		if (r.extra && due) planned.push(r.id);
		else if (!r.extra && !due && (r.status === 'done' || r.status === 'skipped')) extras.push(r.id);
	}
	if (planned.length) db.update(occurrence).set({ extra: false }).where(inArray(occurrence.id, planned)).run();
	if (extras.length) db.update(occurrence).set({ extra: true }).where(inArray(occurrence.id, extras)).run();
}

/** Habits that follow `parentId` now, or followed it on days they keep. */
export function followersOf(parentId: string) {
	return db
		.select({
			id: habit.id,
			schedule: habit.schedule,
			earlierSchedules: habit.earlierSchedules,
			parentId: habit.parentId,
			earlierParents: habit.earlierParents,
			settledThrough: habit.settledThrough
		})
		.from(habit)
		.where(and(eq(habit.direction, 'build'), or(eq(habit.parentId, parentId), like(habit.earlierParents, `%"${parentId}"%`))))
		.all()
		.filter(
			(f) =>
				parentsEver(f.parentId, f.earlierParents).includes(parentId) &&
				(isFollow(f.schedule as Schedule | null) || !!f.earlierSchedules?.some((e) => isFollow(e.schedule)))
		);
}

/**
 * A habit's days from `from` on (all of them when null) were settled again, or for the first
 * time: the habits that follow it take their days from its days, so they count theirs again
 * from the same day.
 * Misses written for days it may no longer have go, and the rest are written again when they
 * settle next, which is always after it (parents first). Misses with something logged in them
 * stay. A habit following one of these is counted again when it settles in turn.
 */
function recountFollowers(parentId: string, from: string | null, today: string) {
	for (const f of followersOf(parentId)) {
		dropMisses(and(eq(occurrence.habitId, f.id), from ? gte(occurrence.date, from) : undefined, lt(occurrence.date, today)));
		if (f.settledThrough && (!from || f.settledThrough >= from)) db.update(habit).set({ settledThrough: from ? addDays(from, -1) : null }).where(eq(habit.id, f.id)).run();
	}
}

/**
 * Write a miss for every due day nobody logged since the habit was last settled. A day left open for its note alone
 * (settlePast) can hold one like any other: a note changes nothing about what counts. `asks`: days left open to be judged
 * by what is in them, which can't. Returns the first day it wrote one for.
 */
function fillMisses(h: Settling, schedule: ScheduleForm, yesterday: string, pauses: Pause[], asks: string[], pd?: ParentDue): string | null {
	const from = h.settledThrough ? addDays(h.settledThrough, 1) : h.startDate;
	if (from > yesterday) return null;
	const rows = db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, variantId: occurrence.variantId, extra: occurrence.extra })
		.from(occurrence)
		.where(eq(occurrence.habitId, h.id))
		.all();
	const noted = new Map(rows.filter((r) => r.status === 'due' && r.date <= yesterday && !asks.includes(r.id)).map((r) => [r.date, r.id]));
	const misses = missedDaysOver(schedule as Schedule, h.earlierSchedules, rows.filter((r) => !noted.has(r.date)), h.startDate, from, yesterday, (d) => !!pauseOn(pauses, h.id, d), pd);
	if (!misses.length) return null;
	const variants = new Set(db.select({ id: variant.id }).from(variant).where(eq(variant.habitId, h.id)).all().map((v) => v.id));
	// Auto-filled Slots get their Tasks, so a missed day can be opened and logged like any other.
	const pickers = new Map<string, ReturnType<typeof pickerFor>>();
	const picksFor = (variantId: string, date: string) => {
		if (!pickers.has(variantId)) pickers.set(variantId, pickerFor(h.accountId, variantId));
		return pickers.get(variantId)!({ habitId: h.id, date });
	};
	const held = misses.flatMap((m) => noted.get(m.date) ?? []);
	const added = misses
		.filter((m) => !noted.has(m.date))
		.map((m) => {
			const variantId = m.variantId && variants.has(m.variantId) ? m.variantId : null;
			return {
				id: occurrenceIdOf(h.id, m.date),
				habitId: h.id,
				variantId,
				date: m.date,
				status: 'missed' as const,
				picks: variantId ? picksFor(variantId, m.date) : null,
				notes: null,
				finishedAt: null,
				level: null
			};
		});
	db.transaction((tx) => {
		for (const ids of chunks(held, IDS)) tx.update(occurrence).set({ status: 'missed', extra: false }).where(inArray(occurrence.id, ids)).run();
		for (const rows of chunks(added, ROWS)) tx.insert(occurrence).values(rows).run();
	});
	return misses.map((m) => m.date).sort()[0];
}

/**
 * The due days a habit that ignores unlogged days was left without a log, from `from` to `to`
 * (never past yesterday): the days settling would have written as misses if it counted them.
 * Read only, so the chain, describe and habit_summary can show them instead of letting them
 * vanish. Empty for every other habit: one that counts them has them as misses already, and
 * a group, a tracker or a break habit has no such days.
 */
export function unloggedDays(habitId: string, from: string, to: string, today: string): string[] {
	const h = db.select().from(habit).where(eq(habit.id, habitId)).get();
	if (!h || h.unlogged !== 'ignore' || h.direction !== 'build' || !h.schedule || !counts(h) || isGroup(h.schedule as Schedule)) return [];
	const last = addDays(today, -1);
	const hi = to < last ? to : last;
	if (from > hi) return [];
	const rows = db
		.select({ date: occurrence.date, status: occurrence.status, variantId: occurrence.variantId, extra: occurrence.extra })
		.from(occurrence)
		.where(eq(occurrence.habitId, h.id))
		.all();
	const pauses = pausesForHabit(h.accountId, h.id);
	return missedDaysOver(h.schedule as Schedule, h.earlierSchedules, rows, h.startDate, from, hi, (d) => !!pauseOn(pauses, h.id, d), followsAt(h, h.schedule, today)).map(
		(m) => m.date
	);
}

/**
 * Auto-filled Slots of a log that have no Task picked yet get one (misses written before
 * picks were, a Slot added later). Returns the log's picks.
 */
export const ensurePicks = worksOut(function ensurePicks(occurrenceId: string): Record<string, string> | null {
	const o = db
		.select({ id: occurrence.id, habitId: occurrence.habitId, date: occurrence.date, variantId: occurrence.variantId, picks: occurrence.picks, accountId: habit.accountId })
		.from(occurrence)
		.innerJoin(habit, eq(occurrence.habitId, habit.id))
		.where(eq(occurrence.id, occurrenceId))
		.get();
	if (!o?.variantId) return o?.picks ?? null;
	const open = db
		.select({ id: slot.id })
		.from(slot)
		.where(and(eq(slot.variantId, o.variantId), isNotNull(slot.fillRule)))
		.all()
		.filter((x) => !o.picks?.[x.id]);
	if (!open.length) return o.picks;
	const fresh = pickForVariant(o.accountId, o.variantId, o);
	const used = new Set(Object.values(o.picks ?? {}));
	const picks = { ...(o.picks ?? {}) };
	for (const x of open) if (fresh[x.id] && !used.has(fresh[x.id])) picks[x.id] = fresh[x.id];
	if (Object.keys(picks).length !== Object.keys(o.picks ?? {}).length)
		db.update(occurrence).set({ picks }).where(eq(occurrence.id, o.id)).run();
	return picks;
});

/**
 * Settle a habit's past days without creating today's Occurrence. A habit in a tree settles
 * with the whole tree, parents first, since the days of a habit that follows its parent come
 * from the parent's days.
 */
export const settle = worksOut(function settle(accountId: string, habitId: string, schedule: ScheduleForm, today: string) {
	if (isGroup(schedule)) return settleTree(accountId, today, false);
	if (inTree(habitId)) settleTree(accountId, today, false);
	// An archived habit isn't in the tree's walk: it settles on its own.
	const h = settlingOf(habitId);
	if (h && (!h.settledThrough || h.settledThrough < addDays(today, -1))) settlePast(h, schedule, today, pausesForHabit(accountId, habitId));
});

/**
 * Does this habit sit inside another, or hold habits inside it, now or on days it keeps from
 * before a move? Then it settles with its tree, and its parents are counted again.
 */
function inTree(habitId: string): boolean {
	const h = db.select({ parentId: habit.parentId, earlierParents: habit.earlierParents }).from(habit).where(eq(habit.id, habitId)).get();
	if (h && parentsEver(h.parentId, h.earlierParents).length) return true;
	return !!db
		.select({ id: habit.id })
		.from(habit)
		.where(or(eq(habit.parentId, habitId), like(habit.earlierParents, `%"${habitId}"%`)))
		.get();
}

/**
 * A past day changed, or several: count the misses of a schedule that carries over again from where they
 * could have changed (see recountFromOver), and settle. Misses with nothing logged in them are the
 * counted ones; anything else stays.
 */
export const recount = worksOut(function recount(accountId: string, habitId: string, schedule: ScheduleForm, changed: string | string[], today: string) {
	if (isGroup(schedule)) return settleTree(accountId, today, false);
	const h = settlingOf(habitId);
	if (!h) return;
	const days = [changed].flat();
	const from = days.flatMap((d) => recountFromOver(schedule as Schedule, h.earlierSchedules, d) ?? []).sort()[0];
	if (from && h.unlogged === 'missed') dropMisses(and(eq(occurrence.habitId, habitId), gte(occurrence.date, from), lt(occurrence.date, today)));
	const back = addDays([...(from ? [from] : []), ...days].sort()[0], -1);
	if (h.settledThrough && h.settledThrough > back) {
		db.update(habit).set({ settledThrough: back }).where(eq(habit.id, habitId)).run();
		h.settledThrough = back;
	}
	// In a tree, parents settle first and the habits that follow this one after it.
	if (inTree(habitId)) settleTree(accountId, today, false);
	const now = settlingOf(habitId);
	if (now && (!now.settledThrough || now.settledThrough < addDays(today, -1))) settlePast(now, schedule, today, pausesForHabit(accountId, habitId));
});

/**
 * Once, after the partial-day rule came in: past days with something logged that were
 * settled as missed are judged again, so a day that reached its Minimum (or had anything
 * logged, for a habit with no Minimum) is done. Days already done are left as they were.
 * Returns how many days changed.
 */
export const restorePartialDays = worksOut(function restorePartialDays(): number {
	const rows = db
		.select({
			id: occurrence.id,
			date: occurrence.date,
			habitId: occurrence.habitId,
			accountId: habit.accountId,
			schedule: habit.schedule,
			settledThrough: habit.settledThrough
		})
		.from(occurrence)
		.innerJoin(habit, eq(occurrence.habitId, habit.id))
		.innerJoin(entry, eq(entry.occurrenceId, occurrence.id))
		.where(and(eq(occurrence.status, 'missed'), eq(habit.direction, 'build'), isNotNull(habit.settledThrough)))
		.groupBy(occurrence.id)
		.all()
		.filter((r) => r.date <= r.settledThrough!);
	if (!rows.length) return 0;
	const v = verdictsFor(rows.map((r) => r.id));
	const back = rows.filter((r) => v.has(r.id) && v.get(r.id) !== 'short');
	if (!back.length) return 0;
	db.update(occurrence).set({ status: 'done' }).where(inArray(occurrence.id, back.map((r) => r.id))).run();
	// A weekly target or a waiting rotation counts its misses again from the earliest such day.
	const first = new Map<string, (typeof back)[number]>();
	for (const r of back) if (!first.has(r.habitId) || r.date < first.get(r.habitId)!.date) first.set(r.habitId, r);
	for (const r of first.values())
		if (r.schedule && carriesOver(r.schedule as Schedule, r.date))
			recount(r.accountId, r.habitId, r.schedule as ScheduleForm, r.date, addDays(r.settledThrough!, 1));
	return back.length;
});

/**
 * A pause (or a vacation, for every habit) was added or taken away: misses written for its
 * days go, and the days are counted again with the pauses as they are now. Misses with
 * something logged in them stay.
 */
export const repaused = worksOut(function repaused(accountId: string, habitId: string | null, start: string, end: string, today: string) {
	// A habit that follows the paused one (or follows one that does) has no days while it is
	// paused either. The paused habit is counted first, then those following it, level by level.
	const all = db
		.select({ id: habit.id, schedule: habit.schedule, parentId: habit.parentId })
		.from(habit)
		.where(and(eq(habit.accountId, accountId), eq(habit.direction, 'build')))
		.all();
	let rows = all;
	if (habitId) {
		rows = all.filter((r) => r.id === habitId);
		for (let i = 0; i < rows.length && i < all.length; i++)
			rows.push(...all.filter((r) => r.parentId === rows[i].id && isFollow(r.schedule as Schedule | null)));
	}
	const last = end < today ? end : addDays(today, -1);
	for (const r of rows) {
		if (!r.schedule) continue;
		if (start <= last) dropMisses(and(eq(occurrence.habitId, r.id), gte(occurrence.date, start), lte(occurrence.date, last)));
		recount(accountId, r.id, r.schedule as ScheduleForm, start, today);
	}
});

/** Settle every build habit of an account, so pages that read the past (Stats, the chain) see every miss. `withToday`: plan today as well, as opening it does. */
export const settleAll = whileUnchanged(function settleAll(accountId: string, today: string, withToday: boolean = false): void {
	settleTree(accountId, today, withToday);
});

/**
 * Keeps the past as it counts now, before anything may count it anew: a day that was due, is settled and has no row
 * counts for nothing, and only that it was settled says so. The habit was in the archive then, before the app kept when.
 */
export function keepUncounted(accountId: string, today: string) {
	settleAll(accountId, today);
	for (const { id, schedule, away } of treeOrder(accountId)) {
		const h = settlingOf(id)!;
		const through = h.settledThrough;
		if (!schedule || isGroup(schedule as Schedule) || h.unlogged !== 'missed' || !through) continue;
		const rows = db
			.select({ date: occurrence.date, status: occurrence.status, variantId: occurrence.variantId, extra: occurrence.extra })
			.from(occurrence)
			.where(eq(occurrence.habitId, id))
			.all();
		const [pauses, pd] = [pausesForHabit(accountId, id), followsAt(h, schedule, today)];
		const off = new Set<string>();
		// Again without those, for a plan that would ask for the same sessions on the days that are left.
		for (let more = true; more; ) {
			const found = missedDaysOver(schedule as Schedule, h.earlierSchedules, rows, h.startDate, h.startDate, through, (d) => off.has(d) || !!pauseOn(pauses, id, d), pd).filter((m) => !off.has(m.date));
			for (const { date } of found) off.add(date);
			more = found.length > 0;
		}
		if (off.size) db.update(habit).set({ away: awayOnToo(away, [...off], rows.map((r) => r.date)) }).where(eq(habit.id, id)).run();
	}
}

/** The account's build habits, each after the habit it sits in, so a routine settles before the habits that follow it. */
function treeOrder(accountId: string) {
	const rows = db
		.select({ id: habit.id, schedule: habit.schedule, parentId: habit.parentId, archived: habit.archived, away: habit.away })
		.from(habit)
		.where(and(eq(habit.accountId, accountId), eq(habit.direction, 'build')))
		.all();
	const depth = new Map(rows.map((r) => [r.id, depthOf(rows, r.id)]));
	return rows.filter((r) => !r.archived || r.away).sort((a, b) => depth.get(a.id)! - depth.get(b.id)!);
}

const leftOpenBefore = (habitId: string, today: string) =>
	!!db.select({ id: occurrence.id }).from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.status, 'due'), lt(occurrence.date, today))).get();

/**
 * Settle every build habit, parents before the habits inside them, then write every group's
 * and routine's days from them. With `withToday`, today's Occurrences are made first, so the
 * parents' today is counted too.
 */
const settleTree = worksOut(function settleTree(accountId: string, today: string, withToday: boolean) {
	for (const r of treeOrder(accountId)) {
		if (!r.schedule || isGroup(r.schedule as Schedule)) continue;
		// An archived one has nothing due any more, but the days before may not all be counted yet: it was archived today
		// or on another device, the routine it follows settled just now and has it count them again, or a change to it
		// left one open.
		if (r.archived && (settlingOf(r.id)?.settledThrough ?? '') >= addDays(today, -1) && !leftOpenBefore(r.id, today)) continue;
		if (withToday) ensureOwnToday(accountId, r.id, r.schedule as ScheduleForm, today);
		else {
			const h = settlingOf(r.id);
			if (h) settlePast(h, r.schedule as ScheduleForm, today, pausesForHabit(accountId, r.id));
		}
	}
	syncTree(accountId, today);
});

/** How deep routines are being counted again from syncTree, so a change can't go round forever. */
let rejudging = 0;

/**
 * Write every group's and routine's days from the habits inside them (see rollup.ts). A past
 * day of a routine that became done (or stopped being done) because of the habits inside it
 * moves a plan that carries over, such as a waiting rotation: its later days are counted
 * again from that day, and so are the habits that follow it. So are those of a day it turned
 * out not to have.
 */
export const syncTree = worksOut(function syncTree(accountId: string, today: string) {
	const flipped = syncParents(accountId, today, pausesOf(accountId));
	if (!flipped.length || rejudging >= 3) return;
	rejudging++;
	try {
		const changed = Map.groupBy(flipped, (f) => f.habitId);
		const gone = new Set(flipped.filter((f) => f.gone).map((f) => f.habitId));
		for (const [habitId, its] of changed) {
			const days = its.map((f) => f.date);
			const r = db.select({ schedule: habit.schedule, earlierSchedules: habit.earlierSchedules }).from(habit).where(eq(habit.id, habitId)).get();
			if (r?.schedule && (gone.has(habitId) || days.some((d) => recountFromOver(r.schedule as Schedule, r.earlierSchedules, d))))
				recount(accountId, habitId, r.schedule as ScheduleForm, days, today);
		}
	} finally {
		rejudging--;
	}
});

/** A group's Occurrence today, as last written by syncParents: none on a paused day still open. */
function groupToday(accountId: string, habitId: string, today: string) {
	const existing = db
		.select()
		.from(occurrence)
		.where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, today)))
		.get();
	if (!existing) return null;
	return existing.status === 'due' && pauseOn(pausesForHabit(accountId, habitId), habitId, today) ? null : existing;
}

/**
 * Create today's Occurrence for a build habit if one is due and none exists yet. A group's
 * comes from the habits inside it: they are brought up to date, and the group's is returned.
 * So is a routine's, once the habits inside it have counted.
 */
export const ensureToday = worksOut(function ensureToday(accountId: string, habitId: string, schedule: ScheduleForm, today: string) {
	if (isGroup(schedule)) {
		settleTree(accountId, today, true);
		return groupToday(accountId, habitId, today);
	}
	const own = ensureOwnToday(accountId, habitId, schedule, today);
	if (!inTree(habitId)) return own;
	settleTree(accountId, today, true);
	const row = db
		.select()
		.from(occurrence)
		.where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, today)))
		.get();
	return row && !emptyExtra(row) ? row : null;
});

/** Habits whose today is being made, so a loop in old parent links can't recurse forever. */
const ensuring = new Set<string>();

/**
 * Today's Occurrence from the habit's own schedule, without counting any parent again. A habit
 * that follows its parent needs the parent's today first.
 */
function ensureOwnToday(accountId: string, habitId: string, schedule: ScheduleForm, today: string) {
	if (isFollow(schedule)) {
		const parent = parentRow(habitId);
		if (parent?.schedule && !isGroup(parent.schedule as Schedule) && !ensuring.has(parent.id)) {
			ensuring.add(parent.id);
			try {
				ensureOwnToday(accountId, parent.id, parent.schedule as ScheduleForm, today);
			} finally {
				ensuring.delete(parent.id);
			}
		}
	}
	const pauses = pausesForHabit(accountId, habitId);
	const h = settlingOf(habitId);
	if (!h) return null;
	settlePast(h, schedule, today, pauses);
	// A habit set to start later has nothing due yet.
	if (today < h.startDate) return null;
	const existing = db
		.select()
		.from(occurrence)
		.where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, today)))
		.get();
	const paused = !!pauseOn(pauses, habitId, today);
	if (existing && paused && existing.status === 'due') return null;
	// Opened on a day off and left empty: today is what the schedule says, as if it weren't there.
	if (existing && emptyExtra(existing)) return plannedFrom(accountId, existing, schedule, today);
	if (existing) return isFollow(schedule) ? replanFollower(accountId, existing, schedule, today) : existing;
	if (paused) return null;
	const variantId = dueOn(schedule as Schedule, history(habitId, today), today, followDue(habitId, schedule, today));
	if (!variantId) return null;
	return createOccurrence(accountId, habitId, variantId, today);
}

/** The same, where Today opens. */
const planToday = worksOut(ensureOwnToday);

/**
 * A habit that follows its routine takes today from the routine's today, which can change
 * after it was planned: a waiting rotation moved on, the routine's schedule was edited. While
 * nothing is in it yet (no value, no note, not logged early by hand), today is planned again:
 * with the Variant the routine's Variant now brings up, or gone when the routine no longer has
 * it due. Anything with something in it stays as it was.
 */
function replanFollower(accountId: string, occ: typeof occurrence.$inferSelect, schedule: ScheduleForm, today: string) {
	if (occ.status !== 'due' || occ.extra || occ.notes || hasEntries(occ.id)) return occ;
	const planned = dueOn(schedule as Schedule, [], today, followDue(occ.habitId, schedule, today));
	if (planned === occ.variantId) return occ;
	if (!planned) {
		db.delete(occurrence).where(eq(occurrence.id, occ.id)).run();
		return null;
	}
	const picks = pickForVariant(accountId, planned, occ);
	db.update(occurrence).set({ variantId: planned, picks }).where(eq(occurrence.id, occ.id)).run();
	return { ...occ, variantId: planned, picks };
}

/**
 * An empty extra on a day the schedule has due after all (a weekly target, a schedule edited since): it becomes that
 * day's log, with the Variant planned. On a day still off, there is no log of today (null), and the empty one waits.
 */
function plannedFrom(accountId: string, occ: typeof occurrence.$inferSelect, schedule: ScheduleForm, today: string) {
	const planned = dueOn(schedule as Schedule, history(occ.habitId, today), today, followDue(occ.habitId, schedule, today));
	if (!planned) return null;
	const picks = planned === occ.variantId ? occ.picks : pickForVariant(accountId, planned, occ);
	db.update(occurrence).set({ extra: false, variantId: planned, picks }).where(eq(occurrence.id, occ.id)).run();
	return { ...occ, extra: false, variantId: planned, picks };
}

/** The habit this one sits in. */
const parentRow = (habitId: string) => {
	const c = db.select({ parentId: habit.parentId }).from(habit).where(eq(habit.id, habitId)).get();
	return c?.parentId ? db.select({ id: habit.id, schedule: habit.schedule }).from(habit).where(eq(habit.id, c.parentId)).get() : undefined;
};

export function createOccurrence(
	accountId: string,
	habitId: string,
	/** null: it had one that isn't there any more. */
	variantId: string | null,
	date: string,
	/** Logged on a day nothing was due. */
	extra = false
) {
	const row = {
		id: occurrenceIdOf(habitId, date),
		habitId,
		variantId,
		date,
		status: 'due' as const,
		picks: variantId ? pickForVariant(accountId, variantId, { habitId, date }) : null,
		notes: null,
		finishedAt: null,
		level: null,
		extra,
		goals: null,
		kept: null,
		rollup: null
	};
	db.insert(occurrence).values(row).run();
	return row;
}

/** For a rotation that is resting today: the Variant you could start early. */
export function nextEarly(habitId: string, schedule: ScheduleForm, today: string) {
	const plan = planOn(schedule as Schedule, today);
	if (plan.kind !== 'rotation' || plan.step !== 'variant') return null;
	return nextInRotation(plan, historyOn(schedule as Schedule, history(habitId, today), today), today)?.variantId ?? null;
}

/** For a habit resting today: the next day it is due, within two months, or null. */
export function nextDue(habitId: string, schedule: ScheduleForm, today: string): string | null {
	return nextDueOf(habitId, schedule, today)?.date ?? null;
}

/** The next day it is due, and the Variant due then. */
export function nextDueOf(habitId: string, schedule: ScheduleForm, today: string): { date: string; variantId: string } | null {
	const past = history(habitId, addDays(today, 1));
	const parent = followDue(habitId, schedule, today);
	// ponytail: one day at a time, 62 at most; a schedule that is due less often than that says nothing.
	for (let d = 1; d <= 62; d++) {
		const date = addDays(today, d);
		const variantId = dueOn(schedule as Schedule, past, date, parent);
		if (variantId) return { date, variantId };
	}
	return null;
}

export interface TodayItem {
	habitId: string;
	/** Resting today: the next day it is due. */
	nextDue?: string | null;
	/** And the Variant due then, for a habit with more than one. */
	nextVariant?: string | null;
	/** Resting for good: its plan in phases ended on this day. */
	ended?: string | null;
	name: string;
	occurrence: {
		id: string;
		status: string;
		variantName: string | null;
		slotCount: number;
		fieldCount: number;
		level: Level | null;
		/** Logged on a day it wasn't due: shown, never counted. */
		extra: boolean;
		/** When it was finished: the day (a later one, for a day logged after the fact) and the time. */
		doneAt: { date: string; time: string } | null;
	} | null;
	streak: string;
	/** Never miss twice: the last one was missed. */
	atRisk: boolean;
	earlyVariant: { id: string; name: string } | null;
	multiVariant: boolean;
	cue: { time: string | null; place: string | null; after: string | null; range: string | null };
	/** Asks before a log hours ahead of its time (engine/day.ts); null on most habits. */
	early: AsksEarly | null;
	afterHabitId: string | null;
	/** Stacked after a Habit that is done today, and still due. */
	upNext: boolean;
	levels: { minimum: string; target: string; stretch: string } | null;
	/** Today's button it picked (src/lib/log/usual.ts); null is the usual. */
	logButton: LogButton | null;
	identities: string[];
	reframe: string | null;
	bundle: { reward: string; strict: boolean } | null;
	reward: { celebrate: boolean; message: string; jar: { total: number; unit: string; goal: string } | null } | null;
	/** Targets have been hit this many times in a row; suggest raising them. */
	progression: { hits: number; by: number; unit: 'percent' | 'steps'; changes: RaiseLine[] } | null;
	/** Started on the log screen and saved, not finished yet. */
	inProgress: boolean;
	countsAlready: boolean;
	/** Started early today (a resting rotation's next Variant) with nothing logged: Not today takes it back. */
	startedEarly: boolean;
	/** A habit done some times a week: how many, for "2 of 5 done this week". */
	perWeek: number | null;
	/** "Same as last time" has a log to copy (see canRepeat): offered in ⋯, or on the button when the habit picks it. */
	canRepeat: boolean;
	areaId: string | null;
	/** Paused until this date (inclusive), for habits in a pause. */
	pausedUntil: string | null;
	stats: HabitStats;
	/** What its main field logged last, for the "Last value" headline: "82.4 kg · −0.6 kg in a week". */
	last: string | null;
	/** How far along today's log is: "3 of 6 glasses" (with +1 on Today) or "2 of 4 steps". */
	progress: Progress | null;
	/** Its times that day, when it is done several times a day (engine/moments.ts): which are logged. Empty on most habits. */
	moments: MomentOn[];
	/** Today's time field, which the focus timer adds its minutes to (progress.ts timedFor), or null when it has none. */
	timed: Timed | null;
	/** The group this habit sits in, when that group is active. */
	parentId: string | null;
	/**
	 * For a group, or a routine on a day the habits inside it count: its rule, today's count,
	 * and the habits inside it (shown on Today or not). A routine can be marked done or skipped
	 * as a whole, which marks the habits inside.
	 */
	group: {
		routine: boolean;
		target: number | null;
		minimum: number | null;
		done: number;
		total: number;
		kids: string[];
		/** A routine whose own Done or Skip marked habits inside it: Undo takes those back. Done only through them, it has no Undo. */
		undoable: boolean;
	} | null;
}

export interface PrepItem {
	habitId: string;
	name: string;
	/** The date of the Occurrence this prepares for. */
	date: string;
	items: { item: string; done: boolean }[];
}

export interface BreakItem {
	habitId: string;
	name: string;
	/** The earliest date a slip can be logged for. */
	startDate: string;
	days: number;
	longest: number;
	slippedToday: number;
	ifThen: { when: string; then: string; habit: string | null } | null;
	/** What counts as a slip, in the person's words: the slip form says it. */
	slipMeans: string | null;
	/** Feelings a slip can be logged with: the form sends the id. */
	triggers: { id: string; name: string }[];
	/** Where and with whom slips were up to that day, for the form to offer again. */
	places: string[];
	with: string[];
	top: Trigger[];
	resistedThisWeek: number;
	identities: string[];
	reframe: string | null;
	cost: { unit: string; month: number; saved: number | null } | null;
	/** Reduce mode: used and allowed in the current day or week. */
	limit: {
		used: number;
		max: number;
		period: 'day' | 'week';
		/** When a taper lowers the limit next, and to what. */
		next: { date: string; max: number } | null;
		/** What of it wasn't kept, so far in that day or week. */
		broken: Broken | null;
		/** Not one of its days: none are allowed today. */
		closed: boolean;
		/** The hours any are allowed in, on a day they are. */
		hours: Hours | null;
	} | null;
	areaId: string | null;
}

/**
 * A day as Today shows it. `today` is the day shown; `now` is the user's real today, later than it for a past day.
 * A past day reads what was logged and never plans anything: counts and streaks are as they stood that day, and what
 * only means something today (Up next, don't miss twice, Raise?, Start early, when it is due next) is left out.
 */
export const loadToday = whileUnchanged(function loadToday(accountId: string, today: string, now: string = today) {
	const past = today < now;
	const all = db
		.select()
		.from(habit)
		.where(and(eq(habit.accountId, accountId), eq(habit.archived, false)))
		.orderBy(asc(habit.sortOrder), asc(byName))
		.all();
	/** On a past day, habits set up later than it: they can be started from that day. */
	const later = past ? all.filter((h) => h.startDate > today).map((h) => ({ habitId: h.id, name: h.name })) : [];
	// A past day shows each habit where it sat and in the Area it had then (moves and Area changes "from today on").
	const habits = past
		? all.filter((h) => h.startDate <= today).map((h) => ({ ...h, parentId: parentOn(h.parentId, h.earlierParents, today), areaId: areaOn(h, today) }))
		: all;

	let build: TodayItem[] = [];
	const todayRows: (typeof occurrence.$inferSelect)[] = [];
	/** Trackers: they keep what is logged and never count, so they stand apart from what is due. */
	const tracking: TodayItem[] = [];
	const resting: TodayItem[] = [];
	const paused: TodayItem[] = [];
	const breaking: BreakItem[] = [];
	const idents = identitiesByHabit(accountId);
	const settings = getSettings(accountId);
	const dayStart = settings.dayStart ?? '00:00';
	const allPauses = pausesOf(accountId);
	// Habits first, then the groups they sit in: a group's day is counted from theirs.
	const groupIds = new Set(habits.filter((h) => h.direction === 'build' && isGroup(h.schedule as Schedule | null)).map((h) => h.id));
	// A routine: a habit with its own schedule and habits inside it. It is judged from them too.
	const hasKids = new Set(habits.filter((h) => h.direction === 'build' && h.parentId).map((h) => h.parentId!));
	const routineIds = new Set(
		habits.filter((h) => h.direction === 'build' && h.schedule && hasKids.has(h.id) && !isGroup(h.schedule as Schedule)).map((h) => h.id)
	);
	const todayOf = new Map<string, ReturnType<typeof ensureToday>>();
	for (const h of habits)
		if (h.direction === 'build' && h.schedule && !groupIds.has(h.id)) {
			if (!past) todayOf.set(h.id, planToday(accountId, h.id, h.schedule as ScheduleForm, today));
			else {
				// A past day is read as it was settled, misses filled in up to now; nothing is planned on it.
				settle(accountId, h.id, h.schedule as ScheduleForm, now);
				todayOf.set(h.id, db.select().from(occurrence).where(and(eq(occurrence.habitId, h.id), eq(occurrence.date, today))).get() ?? null);
			}
		}
	// Also where the one a habit sits in is in the archive, and so isn't among these: its day counts what is due now too.
	if (groupIds.size || habits.some((h) => h.parentId)) syncTree(accountId, now);
	for (const id of groupIds) todayOf.set(id, groupToday(accountId, id, today));
	// What the habits inside did today is in the routine's day now.
	for (const id of routineIds) if (todayOf.get(id)) todayOf.set(id, db.select().from(occurrence).where(eq(occurrence.id, todayOf.get(id)!.id)).get() ?? null);
	const isParent = (id: string | null): id is string => !!id && (groupIds.has(id) || routineIds.has(id));
	const kidsOf = new Map<string, string[]>();
	for (const h of habits) if (isParent(h.parentId)) kidsOf.set(h.parentId, [...(kidsOf.get(h.parentId) ?? []), h.id]);

	for (const h of habits) {
		if (h.direction === 'break') {
			const slips = db
				.select({
					date: slip.date,
					count: slip.count,
					time: slip.time,
					place: slip.place,
					feeling: slip.feeling,
					withWhom: slip.withWhom
				})
				.from(slip)
				.where(eq(slip.habitId, h.id))
				.all()
				// As it stood that day.
				.filter((s) => s.date <= today);
			const dates = slips.map((s) => s.date);
			const monday = weekStart(today);
			breaking.push({
				habitId: h.id,
				name: h.name,
				days: h.limit
					? withinStreak(h.limit, slips, h.startDate, today, dayStart)
					: daysSinceSlip(dates, h.startDate, today),
				longest: longestRun(dates, h.startDate, today),
				slippedToday: slips.filter((s) => s.date === today).reduce((n, s) => n + s.count, 0),
				ifThen: h.ifThen
					? {
							when: h.ifThen.when,
							then: h.ifThen.then,
							habit: habits.find((x) => x.id === h.ifThen?.habitId)?.name ?? null
						}
					: null,
				...slipAsks(h, slips),
				// Slips store the feeling's id: counted by its name now, so a renamed feeling keeps its slips.
				top: topTriggers(
					slips.map((s) => ({ ...s, feeling: optionName(h.triggers ?? DEFAULT_TRIGGERS, s.feeling) })),
					{ ranges: settings.ranges }
				),
				resistedThisWeek: db
					.select({ date: craving.date })
					.from(craving)
					.where(eq(craving.habitId, h.id))
					.all()
					.filter((c) => c.date >= monday && c.date <= today).length,
				identities: idents.get(h.id) ?? [],
				reframe: h.reframe,
				cost: h.cost
					? {
							unit: h.cost.unit,
							month:
								slips
									.filter((s) => s.date.slice(0, 7) === today.slice(0, 7))
									.reduce((n, s) => n + s.count, 0) * h.cost.amount,
							// Saved = what the old daily rate would have cost since the start, minus what
							// slips cost. Only finished days count, so today doesn't count before it ends.
							saved: h.cost.perDay
								? Math.max(
										0,
										(daysBetweenInclusive(h.startDate, addDays(today, -1)) * h.cost.perDay -
											slips
												.filter((s) => s.date >= h.startDate && s.date < today)
												.reduce((n, s) => n + s.count, 0)) *
											h.cost.amount
									)
								: null
						}
					: null,
				limit: h.limit
					? {
							used: usedIn(h.limit, slips, today),
							max: roomOn(h.limit, today),
							period: periodOn(h.limit, today),
							next: nextDrop(h.limit, today),
							broken: brokenIn(h.limit, slips, today, dayStart),
							closed: !openOn(h.limit, today),
							hours: openOn(h.limit, today) ? hoursOn(h.limit, today) : null
						}
					: null,
				areaId: h.areaId
			});
			continue;
		}
		const schedule = h.schedule as ScheduleForm | null;
		if (!schedule) continue;

		const occ = todayOf.get(h.id) ?? null;
		// A routine shows as a parent on days the habits inside it count.
		const group = isGroup(schedule) ? schedule : routineIds.has(h.id) && occ?.rollup ? rollupRuleOf(schedule as Schedule) : null;
		const everyVariant = db.select().from(variant).where(eq(variant.habitId, h.id)).all();
		const variants = everyVariant.filter((v) => !v.archived);
		const marks = db
			.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, level: occurrence.level })
			.from(occurrence)
			.where(eq(occurrence.habitId, h.id))
			.orderBy(asc(occurrence.date))
			.all()
			.filter((m) => !past || m.date <= today);
		const rule = h.streakRule as StreakRule;
		const counted = counts(h);
		const st = counted ? streak(marks, rule, { minimumCounts: h.minimumCounts, today }) : null;
		const anchor = h.cue?.afterHabitId ? habits.find((x) => x.id === h.cue?.afterHabitId) : null;
		const weekPlan = schedule ? planOn(schedule as Schedule, today) : null;
		const inProgress = !!occ && occ.status === 'due' && !!db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, occ.id)).get();

		const item: TodayItem = {
			habitId: h.id,
			name: h.name,
			occurrence: occ
				? {
						id: occ.id,
						status: occ.status,
						variantName: everyVariant.find((v) => v.id === occ.variantId)?.name ?? null,
						slotCount: occ.variantId
							? db.select({ id: slot.id }).from(slot).where(eq(slot.variantId, occ.variantId)).all()
									.length
							: 0,
						/** Fields its Variant's fixed Tasks log: one is a number to add to, more make a whole log to open. */
						fieldCount: occ.variantId
							? db
									.select({ id: metric.id })
									.from(slot)
									.innerJoin(metric, eq(metric.taskId, slot.taskId))
									.where(and(eq(slot.variantId, occ.variantId), eq(metric.archived, false)))
									.all().length
							: 0,
						level: occ.level ?? null,
						extra: occ.extra,
						doneAt:
							occ.status === 'done' && occ.finishedAt
								? { date: todayIn(settings.timeZone, dayStart, occ.finishedAt), time: timeIn(settings.timeZone, occ.finishedAt) }
								: null
					}
				: null,
			streak: st ? describeStreak(st, rule) : '',
			atRisk: !past && !!st?.atRisk,
			earlyVariant: null,
			multiVariant: variants.length > 1,
			cue: {
				time: h.cue?.time ?? null,
				place: h.cue?.place ?? null,
				after: anchor?.name ?? h.cue?.afterText ?? null,
				range: h.cue?.range ?? null
			},
			early: past ? null : asksEarly(h, (id) => habits.find((x) => x.id === id), settings.ranges, dayStart),
			afterHabitId: anchor?.id ?? null,
			upNext: false,
			levels: h.levels?.enabled
				? { minimum: h.levels.minimum, target: h.levels.target, stretch: h.levels.stretch }
				: null,
			logButton: h.logButton ?? null,
			identities: idents.get(h.id) ?? [],
			reframe: h.reframe,
			bundle: h.bundle?.reward ? h.bundle : null,
			reward:
				h.reward && (h.reward.celebrate || h.reward.jar)
					? {
							celebrate: h.reward.celebrate,
							message: h.reward.message,
							jar: h.reward.jar
								? {
										total:
											Math.round(marks.filter((m) => m.status === 'done').length * h.reward.jar.amount * 100) /
											100,
										unit: h.reward.jar.unit,
										goal: h.reward.jar.goal
									}
								: null
						}
					: null,
			progression: past ? null : progressionFor(h.progression, marks, h.progressionFrom, variants.map((v) => v.id)),
			inProgress,
			// Logged short of the target but enough for the habit's rule: the day counts when it ends, as a Finish now would.
			countsAlready: inProgress && verdictsFor([occ!.id]).get(occ!.id) === 'counts',
			startedEarly: !past && !!occ && occ.status !== 'done' && !inProgress && startedEarlyOn(accountId, h.id, today),
			perWeek: weekPlan?.kind === 'frequency' && weekPlan.period === 'week' ? weekPlan.times : null,
			canRepeat: canRepeat(h.id, { id: occ?.id ?? null, date: today, variantId: occ?.variantId ?? null }),
			areaId: h.areaId,
			pausedUntil: pauseOn(allPauses, h.id, today)?.end ?? null,
			// A tracker's logs are never done or missed, so it has no share of days done.
			stats: counted ? habitStats(marks, today) : { ...habitStats(marks, today), consistency: null },
			last: group ? null : (lastValue(h.id, today)?.text ?? null),
			progress: null,
			moments: [],
			timed: null,
			parentId: isParent(h.parentId) ? h.parentId : null,
			group: group
				? {
						routine: routineIds.has(h.id),
						target: group.target,
						minimum: group.minimum,
						done: occ?.rollup?.done ?? 0,
						total: occ?.rollup?.total ?? 0,
						kids: kidsOf.get(h.id) ?? [],
						undoable: !!occ && routineIds.has(h.id) && (occ.status === 'done' || occ.status === 'skipped') && markedBy(accountId, occ).length > 0
					}
				: null
		};
		if (!counted) tracking.push(item);
		else if (occ) {
			build.push(item);
			todayRows.push(occ);
		}
		else if (item.pausedUntil) paused.push(item);
		else if (past) resting.push(item);
		else {
			const early = nextEarly(h.id, schedule, today);
			const v = variants.find((x) => x.id === early);
			item.earlyVariant = v ? { id: v.id, name: v.name } : null;
			const next = nextDueOf(h.id, schedule, today);
			item.nextDue = next?.date ?? null;
			item.nextVariant = next && variants.length > 1 ? (variants.find((x) => x.id === next.variantId)?.name ?? null) : null;
			// A plan in phases whose last phase is over (a course of tablets): the day it ended.
			const last = isPhases(schedule) ? phaseSpans(schedule as Phases).at(-1) : undefined;
			item.ended = !next && last?.to && last.to < today ? last.to : null;
			resting.push(item);
		}
	}

	// Cue times first, in the order the day is lived, each stacked habit right after its anchor.
	// A cue that names only a part of the day sorts at that part's start.
	// One done several times a day stands at the first time that isn't logged yet.
	const cueOf = new Map(habits.map((h) => [h.id, h.cue]));
	const moments = momentsFor(todayRows, (id) => cueClock(cueOf.get(id), settings.ranges), dayStart);
	for (const b of build) b.moments = (moments.get(b.occurrence?.id ?? '') ?? []).map(({ clock, done }) => ({ clock, done }));
	const sortKey = (b: TodayItem) => {
		const t = b.moments.length ? (b.moments.find((m) => !m.done) ?? b.moments.at(-1)!).clock : cueClock(b.cue, settings.ranges);
		return t ? String(dayOrder(t, dayStart)).padStart(4, '0') : null;
	};
	// A past day done at its Minimum still shows how far it is from the Target: a +1 there goes on counting toward it.
	const progress = progressFor(past ? todayRows.map((o) => (o.status === 'done' && o.level === 'minimum' ? { ...o, level: null } : o)) : todayRows);
	for (const b of build) b.progress = (b.occurrence && progress.get(b.occurrence.id)) || null;
	const timed = timedFor(todayRows, accountId);
	for (const b of build) b.timed = (b.occurrence && timed.get(b.occurrence.id)) || null;
	build = orderByCue(build.map((b) => ({ ...b, id: b.habitId, time: sortKey(b), afterId: b.afterHabitId })));
	const onToday = new Set(build.map((b) => b.habitId));
	for (const b of build) if (b.afterHabitId && !onToday.has(b.afterHabitId)) b.afterHabitId = null;
	const doneToday = new Set(build.filter((b) => b.occurrence?.status === 'done').map((b) => b.habitId));
	for (const b of build)
		b.upNext = !past && !!b.afterHabitId && doneToday.has(b.afterHabitId) && b.occurrence?.status === 'due';
	return { build, tracking, resting, paused, breaking, later };
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Entries that log a place's plan at a level: that level's sets and numbers (see engine/levels.ts). `strict`: a place
 * with Minimum numbers logs only those, so a short day never holds a full day's numbers.
 */
function targetEntries(
	tx: Tx,
	s: Pick<Position, 'sets' | 'targets' | 'minTargets' | 'stretchTargets' | 'minSets' | 'stretchSets'>,
	taskId: string,
	level: Level | null,
	strict = false
): Record<string, unknown>[] {
	const targets = numbersAt(s, level, strict);
	const metrics = tx.select().from(metric).where(and(eq(metric.taskId, taskId), eq(metric.archived, false))).all();
	const repeating = metrics.filter((m) => m.repeats && targets[m.id] !== undefined);
	const single = metrics.filter((m) => !m.repeats && targets[m.id] !== undefined);
	const sets = repeating.length ? Math.max(1, setsAt(s, level) ?? 1) : 0;
	const out: Record<string, unknown>[] = [];
	for (let i = 0; i < sets; i++) out.push(Object.fromEntries(repeating.map((m) => [m.id, targets[m.id]])));
	if (single.length) out.push({ ...Object.fromEntries(single.map((m) => [m.id, targets[m.id]])), _summary: true });
	return out;
}

/** A Slot that picks its Task each day by a rule (auto-filled), not one fixed Task. */
const autoFilled = (tx: Tx, slotId: string) => !!tx.select({ id: slot.id }).from(slot).where(and(eq(slot.id, slotId), isNull(slot.taskId))).get();

function slotsOf(occ: typeof occurrence.$inferSelect) {
	const slots = occ.variantId
		? db.select().from(slot).where(eq(slot.variantId, occ.variantId)).orderBy(asc(slot.sortOrder)).all()
		: [];
	const picks = occ.picks ?? {};
	return slots.map((s) => ({ slot: s, taskId: picks[s.id] ?? s.taskId }));
}

const daysBetweenInclusive = (a: string, b: string) =>
	Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1);

function progressionFor(
	p: Progression | null,
	marks: (Parameters<typeof hitsInARow>[0][number] & { id: string })[],
	since: string | null,
	variantIds: string[]
) {
	if (!p || hitsInARow(marks, since) < p.after) return null;
	// Only a day that met its targets counts toward raising them, whatever level it was logged at.
	const short = shortOfTarget(marks.filter((m) => m.status === 'done' && (!since || m.date > since)).map((m) => m.id));
	const hits = hitsInARow(marks.map((m) => (short.has(m.id) ? { ...m, level: 'minimum' as const } : m)), since);
	return hits >= p.after ? { hits, by: p.by, unit: p.unit, changes: previewRaise(p, variantIds) } : null;
}

/** The raise Today suggests for a habit now, or null. */
export function raiseFor(h: { id: string; progression: Progression | null; progressionFrom: string | null }) {
	if (!h.progression) return null;
	const marks = db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, level: occurrence.level })
		.from(occurrence)
		.where(eq(occurrence.habitId, h.id))
		.orderBy(asc(occurrence.date))
		.all();
	const variants = db.select({ id: variant.id }).from(variant).where(and(eq(variant.habitId, h.id), eq(variant.archived, false))).all();
	return progressionFor(h.progression, marks, h.progressionFrom, variants.map((v) => v.id));
}

/**
 * What Raise would change, a line for each Task ("Bench press: Reps 8→9, Weight 80→84"), so one can be raised alone. A
 * Task with other targets in another Variant has a line for each, with the Variant's name.
 */
export function previewRaise(p: Progression, variantIds: string[]): RaiseLine[] {
	if (!variantIds.length) return [];
	const named = db.select({ id: variant.id, name: variant.name }).from(variant).where(inArray(variant.id, variantIds)).orderBy(asc(variant.sortOrder)).all();
	const variants = named.map((v) => v.id);
	const slots = db
		.select()
		.from(slot)
		.where(inArray(slot.variantId, variantIds))
		.orderBy(asc(slot.sortOrder))
		.all()
		.filter((s) => s.taskId && s.targets && Object.keys(s.targets).length)
		.sort((a, b) => variants.indexOf(a.variantId) - variants.indexOf(b.variantId));
	const lines: (RaiseLine & { taskId: string; variantId: string })[] = [];
	for (const s of slots) {
		const t = db.select({ name: task.name }).from(task).where(eq(task.id, s.taskId!)).get();
		const names = new Map(
			db.select({ id: metric.id, name: metric.name }).from(metric).where(and(eq(metric.taskId, s.taskId!), eq(metric.archived, false))).orderBy(asc(metric.sortOrder)).all().map((m) => [m.id, m.name])
		);
		const next = raise(s.targets!, p, stepsOf(Object.keys(s.targets!)));
		// In the Task's own order, so the same targets read the same in every Variant.
		const what = [...names]
			.filter(([k]) => s.targets![k] !== undefined)
			.map(([k, name]) => `${name} ${s.targets![k]}→${next[k]}`)
			.join(', ');
		if (!what) continue;
		const same = lines.find((l) => l.taskId === s.taskId && l.what === what);
		if (same) same.slots.push(s.id);
		else lines.push({ slots: [s.id], name: t?.name ?? 'Task', what, taskId: s.taskId!, variantId: s.variantId });
	}
	// The lines of one Task together, where its first one stands.
	const first = (l: (typeof lines)[number]) => lines.findIndex((x) => x.taskId === l.taskId);
	return lines
		.toSorted((a, b) => first(a) - first(b))
		.map((l) => {
			const others = lines.some((x) => x !== l && x.taskId === l.taskId && x.variantId !== l.variantId);
			return { slots: l.slots, name: `${l.name}${others ? ` (${named.find((v) => v.id === l.variantId)?.name})` : ''}`, what: l.what };
		});
}

/** Prep checklists for build habits due tomorrow. */
export function loadPrep(accountId: string, today: string): PrepItem[] {
	const tomorrow = addDays(today, 1);
	const habits = db
		.select()
		.from(habit)
		.where(and(eq(habit.accountId, accountId), eq(habit.archived, false), eq(habit.direction, 'build')))
		.orderBy(asc(habit.sortOrder), asc(byName))
		.all()
		.filter((h) => h.prep?.length && h.schedule);
	const out: PrepItem[] = [];
	for (const h of habits) {
		// Assume today's due Occurrence gets done, so a rotation looks one step ahead.
		const past = history(h.id, tomorrow);
		const todayOcc = db
			.select()
			.from(occurrence)
			.where(and(eq(occurrence.habitId, h.id), eq(occurrence.date, today)))
			.get();
		if (todayOcc?.status === 'due') past.push({ date: today, variantId: todayOcc.variantId, status: 'done' });
		if (!dueOn(h.schedule as Schedule, past, tomorrow, followDue(h.id, h.schedule, today))) continue;
		const ticks = new Set(
			db
				.select({ item: prepTick.item })
				.from(prepTick)
				.where(and(eq(prepTick.habitId, h.id), eq(prepTick.date, tomorrow)))
				.all()
				.map((t) => t.item)
		);
		out.push({
			habitId: h.id,
			name: h.name,
			date: tomorrow,
			items: h.prep!.map((item) => ({ item, done: ticks.has(item) }))
		});
	}
	return out;
}

/**
 * Mark an Occurrence done at a level without opening the Log screen: every fixed Slot
 * gets Entries from that level's targets (falling back to Target), so History shows them.
 */
/**
 * Required fields a one-tap log left empty, by "Task: field". A one-tap log that leaves one
 * empty is put back to due (its values kept) so the quick log screen can ask for it.
 */
export function missingRequired(occurrenceId: string): string[] {
	const occ = db.select().from(occurrence).where(eq(occurrence.id, occurrenceId)).get();
	if (!occ) return [];
	const entries = db.select().from(entry).where(eq(entry.occurrenceId, occ.id)).all();
	const empty = (v: unknown) => v === undefined || v === null || v === '' || v === false;
	const out: string[] = [];
	const positions = positionsOf(occ);
	const { at } = place(positions, entries);
	for (const p of positions) {
		const required = db
			.select()
			.from(metric)
			.where(and(eq(metric.taskId, p.taskId), eq(metric.required, true), eq(metric.archived, false)))
			.all();
		if (!required.length) continue;
		const name = db.select({ name: task.name }).from(task).where(eq(task.id, p.taskId)).get()?.name ?? '';
		const mine = at.get(p.path) ?? [];
		const sets = mine.filter((e) => !(e.values as Record<string, unknown>)._summary);
		const summary = (mine.find((e) => (e.values as Record<string, unknown>)._summary)?.values ?? {}) as Record<string, unknown>;
		for (const m of required) {
			const bad = m.repeats
				? !sets.length || sets.some((e) => empty((e.values as Record<string, unknown>)[m.id]))
				: empty(summary[m.id]) && !sets.some((e) => !empty((e.values as Record<string, unknown>)[m.id]));
			if (bad && !out.includes(`${name}: ${m.name}`)) out.push(`${name}: ${m.name}`);
		}
	}
	return out;
}

/** After a one-tap log: if a required field is empty, back to due. True when input is needed. */
function needsInput(occurrenceId: string): boolean {
	if (!missingRequired(occurrenceId).length) return false;
	db.update(occurrence).set({ status: 'due', finishedAt: null }).where(eq(occurrence.id, occurrenceId)).run();
	return true;
}

/** A Yes or no Task or a step: no fields and nothing inside, so logging it is a tick. */
const isTickOnly = (tx: Tx, p: Pick<Position, 'taskId' | 'kids'>): boolean => !p.kids && !hasFields(tx, p.taskId);
const hasFields = (tx: Tx, taskId: string): boolean => !!tx.select({ id: metric.id }).from(metric).where(and(eq(metric.taskId, taskId), eq(metric.archived, false))).get();

/**
 * A log keeps the plan it had when its Slots changed later (keepGoals). A Minimum or Stretch set after that isn't in
 * the kept plan, so logging that level takes the level's numbers and sets from the Slot as it is now; its Target stays
 * as kept.
 */
function levelsNow(tx: Tx, occ: typeof occurrence.$inferSelect, positions: Position[], level: Level | null): Position[] {
	if (!occ.goals || (level !== 'minimum' && level !== 'stretch')) return positions;
	const key = level === 'minimum' ? 'minTargets' : 'stretchTargets';
	const setsKey = level === 'minimum' ? 'minSets' : 'stretchSets';
	const now = new Map(
		tx
			.select()
			.from(slot)
			.where(inArray(slot.id, [...new Set(positions.map((p) => p.slotId))]))
			.all()
			.map((s) => [s.id, s])
	);
	return positions.map((p) => {
		const s = now.get(p.slotId);
		if (p.depth > 0 || !s) return p;
		const numbers = !Object.keys(p[key] ?? {}).length && s[key] && Object.keys(s[key]).length ? { [key]: s[key] } : {};
		const sets = p[setsKey] == null && s[setsKey] != null ? { [setsKey]: s[setsKey] } : {};
		return { ...p, ...numbers, ...sets };
	});
}

/**
 * One tap: done at a level with its targets. What is logged already stays: sets are added up to the level's count, and a
 * number only changes when the target asks more than it holds, so 25 minutes never become a Minimum's 15. Returns
 * 'needsInput' when a required field is still empty. `added` collects where in the log's order it wrote an entry, so an
 * Undo can take away exactly those. `only`: one moment of a habit done several times a day (engine/moments.ts), by its
 * Slots. Just those are logged, and the day stays open ('part') while another moment of that level has nothing in it.
 * `without`: habits whose logs a Task's last time isn't taken from.
 */
export function quickDone(occurrenceId: string, level: Level | null, added: number[] = [], only: readonly string[] | null = null, without?: ReadonlySet<string>): 'done' | 'part' | 'needsInput' | 'gone' {
	ensurePicks(occurrenceId);
	const occ = db.select().from(occurrence).where(eq(occurrence.id, occurrenceId)).get();
	if (!occ) return 'gone';
	const left = db.transaction((tx) => {
		const have = tx.select().from(entry).where(eq(entry.occurrenceId, occ.id)).orderBy(asc(entry.sortOrder)).all();
		let order = have.reduce((n, e) => Math.max(n, e.sortOrder + 1), 0);
		const positions = levelsNow(tx, occ, positionsOf(occ, { q: tx }), level);
		const here = place(positions, have).at;
		// The places the level holds (see engine/levels.ts): when the plan gives the Minimum numbers or sets of its own,
		// only the places that have some, and a field without a Minimum number there is left empty rather than given its
		// Target: nothing is logged that wasn't the plan for a short day. With nothing of its own anywhere, the level is a label.
		const held = placesAt(positions, level, (p) => isTickOnly(tx, p));
		// A moment the level holds nothing of (an evening left out of a short day) logs what the level does hold.
		const now = only && positions.some((p) => held.has(p.path) && only.includes(p.slotId)) ? only : null;
		// Every place in the level, parts and rounds included. "Done" means every step: a Yes or
		// no Task and each step inside a Task is ticked.
		for (const p of positions) {
			if (!held.has(p.path) || (now && !now.includes(p.slotId))) continue;
			const mine = here.get(p.path) ?? [];
			const add = (values: Record<string, unknown>) => {
				added.push(order);
				tx.insert(entry).values({ id: randomUUID(), occurrenceId: occ.id, taskId: p.taskId, path: p.path, values, sortOrder: order++ }).run();
			};
			if (isTickOnly(tx, p)) {
				if (!mine.length) add({ done: true });
				continue;
			}
			let rows = targetEntries(tx, p, p.taskId, level, true);
			// An auto-filled Slot has no targets: the day's pick logs what it did last time, as Same as last would,
			// rather than drop out of the log while the day counts as done.
			if (!rows.length && !mine.length && !Object.keys(numbersAt(p, level)).length && p.partId === null && autoFilled(tx, p.slotId))
				rows = lastEntries(p.taskId, occ.id, p.path, { earlierOnly: true, without }).map((v) => withTurn(asPlan(v), null));
			const once = mine.find((e) => e.values._summary === true);
			for (const values of rows.filter((v) => v._summary !== true).slice(setsIn(mine.map((e) => e.values).filter((v) => v._summary !== true)).length)) add(values);
			for (const values of rows.filter((v) => v._summary === true)) {
				if (!once) add(values);
				else tx.update(entry).set({ values: atLeast(tx, once.values, values) }).where(eq(entry.id, once.id)).run();
			}
		}
		if (now) {
			const after = place(positions, tx.select().from(entry).where(eq(entry.occurrenceId, occ.id)).orderBy(asc(entry.sortOrder)).all());
			const empty = (p: Position) => held.has(p.path) && isStep(p, hasFields(tx, p.taskId) ? 1 : 0) && !after.at.get(p.path)?.length && !after.orphans.some((e) => e.path === p.path);
			// Fields with no target to fill in: this moment needs its numbers first.
			if (positions.some((p) => now.includes(p.slotId) && empty(p))) return 'needsInput';
			if (positions.some(empty)) return 'part';
		}
		tx.update(occurrence)
			.set({ status: 'done', finishedAt: new Date(), level: level === 'target' ? null : level })
			.where(eq(occurrence.id, occ.id))
			.run();
		return null;
	});
	return left ?? (needsInput(occ.id) ? 'needsInput' : 'done');
}

/** A place's once-per-log values with a level's targets put in where nothing is logged yet, or less than the target asks. */
function atLeast(tx: Tx, logged: Record<string, unknown>, targets: Record<string, unknown>): Record<string, unknown> {
	const ids = Object.keys(targets).filter((k) => k !== '_summary');
	const less = new Set(ids.length ? tx.select({ id: metric.id }).from(metric).where(and(inArray(metric.id, ids), eq(metric.better, 'less'))).all().map((m) => m.id) : []);
	const kept = (id: string) => typeof logged[id] === 'number' && (less.has(id) || (logged[id] as number) >= (targets[id] as number));
	return { ...logged, ...Object.fromEntries(ids.filter((id) => !kept(id)).map((id) => [id, targets[id]])) };
}

/**
 * Fields set to start blank: a reading such as today's weight is never copied from an old day.
 * Archived fields aren't either: they are kept for History, not logged again.
 */
function blankMetricIds(tx: Tx | typeof db, taskId: string): Set<string> {
	return new Set(
		tx
			.select({ id: metric.id, prefill: metric.prefill, archived: metric.archived })
			.from(metric)
			.where(eq(metric.taskId, taskId))
			.all()
			.filter((m) => m.prefill === 'blank' || m.archived)
			.map((m) => m.id)
	);
}

type Values = Record<string, unknown>;

/**
 * The finished log "Same as last" copies for a habit's day: the latest from before that day (never
 * one after it), of the same Variant when there is one. `id` is that day's Occurrence, if any.
 */
function lastLogFor(habitId: string, day: { id: string | null; date: string; variantId: string | null }) {
	const finished = db
		.select({ id: occurrence.id, date: occurrence.date, level: occurrence.level, variantId: occurrence.variantId, picks: occurrence.picks })
		.from(occurrence)
		.where(and(eq(occurrence.habitId, habitId), eq(occurrence.status, 'done')))
		.orderBy(desc(occurrence.date), desc(occurrence.finishedAt))
		.all();
	const at = { id: day.id ?? '', date: day.date };
	return (
		lastTimeFor(
			finished.filter((o) => o.variantId === day.variantId),
			at,
			{ earlierOnly: true }
		) ?? lastTimeFor(finished, at, { earlierOnly: true })
	);
}

/**
 * The log that is a day's last time: its last one (see lastLogFor). None on a Variant never logged that has targets of
 * its own: another Variant's log is no last time of it.
 */
export function lastTimeOf(habitId: string, day: { id: string | null; date: string; variantId: string | null }) {
	const src = lastLogFor(habitId, day);
	if (!src || !day.variantId || src.variantId === day.variantId) return src ?? null;
	const planned = db.select({ targets: slot.targets }).from(slot).where(eq(slot.variantId, day.variantId)).all().some((x) => Object.keys(x.targets ?? {}).length);
	return planned ? null : src;
}

/**
 * Whether "Same as last" has something to copy for a habit's day: its last time (see lastTimeOf) holds
 * a value it copies, or one tick. Ticked steps alone are a checklist, so the log opens and only what
 * was done gets ticked; readings set to start blank are never copied, so there is nothing to repeat.
 */
export function canRepeat(habitId: string, day: { id: string | null; date: string; variantId: string | null }): boolean {
	const src = lastTimeOf(habitId, day);
	if (!src) return false;
	const rows = db.select({ taskId: entry.taskId, values: entry.values }).from(entry).where(eq(entry.occurrenceId, src.id)).all();
	const blank = new Map<string, Set<string>>();
	let ticks = 0;
	for (const r of rows) {
		const values = r.values as Values;
		if (isTick(values)) {
			ticks++;
			continue;
		}
		if (!blank.has(r.taskId)) blank.set(r.taskId, blankMetricIds(db, r.taskId));
		const skip = blank.get(r.taskId)!;
		if (Object.entries(withTurn(withoutKind(asPlan(values)), null)).some(([k, v]) => k !== '_summary' && !skip.has(k) && v !== null && v !== undefined && v !== '')) return true;
	}
	return ticks === 1;
}

/**
 * "Same as last time": copy the last finished log (of the same Variant when there is one, and
 * from before this day) and finish. Everything comes from that one log, so values from
 * different days never mix: sets, single values, tick boxes, ticked steps, and the Task an
 * auto-filled Slot used. Places are matched by Task and how many times it came before, so
 * round 2 of a Circuit copies round 2. A place that log left empty stays empty: nothing is
 * made up. A place that log didn't have takes its Task's own last log from before this day,
 * then the targets. With no log of this Variant to copy, a place this Variant gives targets to
 * takes its targets, never another Variant's numbers. Fields set to start blank are never copied. Places already logged
 * here are kept as they are, so a half-done workout only gets the rest filled in. On such a log
 * a step or Yes or no Task left unticked stays unticked: copying a tick would say it was done
 * (an evening dose ticked in the morning); numbers are what "the rest as last time" fills.
 * Returns 'needsInput', with the Occurrence back to due, when a required field is still empty
 * or a Task got nothing to log, so the quick log can ask for it. `added` collects where
 * in the log's order it wrote an entry, so an Undo can take away exactly those. `without`: habits whose logs a Task's own
 * last log isn't taken from.
 */
export function sameAsLast(occurrenceId: string, added: number[] = [], without?: ReadonlySet<string>): 'done' | 'needsInput' | 'gone' {
	ensurePicks(occurrenceId);
	let occ = db.select().from(occurrence).where(eq(occurrence.id, occurrenceId)).get();
	if (!occ) return 'gone';
	const source = lastLogFor(occ.habitId, occ);
	const lastLevel = source?.level ?? null;
	const from = source
		? db
				.select({ taskId: entry.taskId, path: entry.path, values: entry.values })
				.from(entry)
				.where(eq(entry.occurrenceId, source.id))
				.orderBy(asc(entry.sortOrder))
				.all()
		: [];

	// An auto-filled Slot uses the Task it used last time, so there is something to copy.
	if (source?.picks && occ.variantId === source.variantId) {
		const picks = { ...(occ.picks ?? {}) };
		let changed = false;
		for (const { slot: s } of slotsOf(occ)) {
			const was = source.picks[s.id];
			if (s.fillRule && was && picks[s.id] !== was && from.some((e) => e.taskId === was)) {
				picks[s.id] = was;
				changed = true;
			}
		}
		if (changed) {
			db.update(occurrence).set({ picks }).where(eq(occurrence.id, occ.id)).run();
			occ = { ...occ, picks };
		}
	}

	let empty = false;
	db.transaction((tx) => {
		const have = tx
			.select({ taskId: entry.taskId, path: entry.path, values: entry.values, sortOrder: entry.sortOrder })
			.from(entry)
			.where(eq(entry.occurrenceId, occ!.id))
			.orderBy(asc(entry.sortOrder))
			.all();
		const positions = positionsOf(occ!, { q: tx });
		const here = place(positions, have).at;
		const started = have.length > 0;
		const sameVariant = !!source && source.variantId === occ!.variantId;
		// The places of that log, by Task and how many times the Task came before.
		const keyed = (ps: Position[]) => {
			const n = new Map<string, number>();
			return ps.map((p) => {
				const k = n.get(p.taskId) ?? 0;
				n.set(p.taskId, k + 1);
				return { p, key: `${p.taskId}|${k}` };
			});
		};
		const srcPositions = source ? positionsOf(source, { q: tx, keep: partIdsIn(from) }) : [];
		const srcAt = place(srcPositions, from).at;
		const inSource = new Map(keyed(srcPositions).map(({ p, key }) => [key, (srcAt.get(p.path) ?? []).map((e) => e.values)]));
		let order = have.reduce((n, e) => Math.max(n, e.sortOrder + 1), 0);
		for (const { p, key } of keyed(positions)) {
			// Logged here already: kept, never filled a second time.
			if (here.get(p.path)?.length) continue;
			const add = (values: Values) => {
				added.push(order);
				tx.insert(entry).values({ id: randomUUID(), occurrenceId: occ!.id, taskId: p.taskId, path: p.path, values, sortOrder: order++ }).run();
			};
			// From the one log above. A place it had stays as it left it, empty too; a place it
			// didn't have falls back to its Task's own last log from before this day, then its targets.
			// Another Variant's log (a new phase's first day, the other day of a rotation) doesn't copy into a place
			// this plan gives targets to: those are what this Variant aims for, not what the other one did.
			const planned = !sameVariant && Object.keys(p.targets ?? {}).length > 0;
			const had = planned ? undefined : inSource.get(key);
			const prev = planned ? [] : (had ?? lastEntries(p.taskId, occ!.id, p.path, { earlierOnly: true, without }));
			if (isTickOnly(tx, p)) {
				if (prev.some(isTick) && !started) add({ done: true });
				continue;
			}
			const blank = blankMetricIds(tx, p.taskId);
			let wrote = 0;
			for (const values of prev.length || had ? prev : targetEntries(tx, p, p.taskId, lastLevel)) {
				// Copied whole, a superset is done as one again; a part of one, or from another log, is not.
				const from = had && !started ? values : withTurn(values, null);
				const kept = Object.fromEntries(Object.entries(asPlan(from)).filter(([k]) => !blank.has(k)));
				if (Object.keys(kept).some((k) => k !== '_summary' && k !== KIND && k !== TURN)) {
					add(kept);
					wrote++;
				}
			}
			// Nothing to copy from anywhere: ask on the quick log, if it has a field to ask with. A
			// place the last log left empty is left empty again, as it was.
			if (!wrote && !had && tx.select({ id: metric.id }).from(metric).where(and(eq(metric.taskId, p.taskId), eq(metric.archived, false), or(eq(metric.quick, true), eq(metric.required, true)))).get())
				empty = true;
		}
		tx.update(occurrence)
			.set({ status: 'done', finishedAt: new Date(), level: lastLevel })
			.where(eq(occurrence.id, occ!.id))
			.run();
	});
	if (empty) {
		db.update(occurrence).set({ status: 'due', finishedAt: null }).where(eq(occurrence.id, occ.id)).run();
		return 'needsInput';
	}
	return needsInput(occ.id) ? 'needsInput' : 'done';
}

/**
 * Put a finished or skipped Occurrence back to due. `clear` also removes its Entries (undoing a one-tap log); `drop`
 * removes only those at these places in the log's order (what one tap wrote into a log that had something already).
 */
export function reopen(occurrenceId: string, clear: boolean, drop: number[] = []) {
	db.transaction((tx) => {
		if (clear) tx.delete(entry).where(eq(entry.occurrenceId, occurrenceId)).run();
		else if (drop.length) tx.delete(entry).where(and(eq(entry.occurrenceId, occurrenceId), inArray(entry.sortOrder, drop))).run();
		tx.update(occurrence)
			// A cleared log holds nothing that needs the plan it had: it takes the Slots as they are now, as a day never logged would.
			.set({ status: 'due', finishedAt: null, level: null, ...(clear ? { goals: null, kept: null } : {}) })
			.where(eq(occurrence.id, occurrenceId))
			.run();
	});
}

/**
 * What a Task was planned for in the log lastEntries reads, when that log was of the same habit on another Variant than
 * this one: the targets of its place then. Null when it was the same Variant, another habit, or there was none.
 */
export function lastPlan(taskId: string, occ: { id: string; habitId: string; date: string; variantId: string | null }, without?: ReadonlySet<string>): Record<string, number> | null {
	const prev = lastTimeFor(
		db
			.select({ id: occurrence.id, date: occurrence.date, habitId: occurrence.habitId, variantId: occurrence.variantId, picks: occurrence.picks, goals: occurrence.goals, kept: occurrence.kept })
			.from(entry)
			.innerJoin(occurrence, eq(entry.occurrenceId, occurrence.id))
			.where(and(eq(entry.taskId, taskId), eq(occurrence.status, 'done')))
			.orderBy(desc(occurrence.date), desc(occurrence.finishedAt))
			.all()
			.filter((o) => !without?.has(o.habitId)),
		occ
	);
	if (!prev || prev.habitId !== occ.habitId || prev.variantId === occ.variantId) return null;
	return positionsOf(prev).find((p) => p.taskId === taskId)?.targets ?? {};
}

/**
 * The most recent Entries of a Task before a given Occurrence, used to prefill. With a `path`,
 * the ones from the same place last time (round 2 of a Circuit prefills round 2), else the
 * first place it had there, so rounds and Slots don't run together. `without`: habits whose logs aren't read, for a page
 * that shows it while they are hidden.
 */
export const lastEntries = (...of: Parameters<typeof lastLog>) => lastLog(...of).values;
/** The same, with the log they are from. */
export function lastLog(taskId: string, beforeOccurrenceId: string, path?: string, opts: { earlierOnly?: boolean; without?: ReadonlySet<string> } = {}): { id: string | null; values: Values[] } {
	const occ = db
		.select({ id: occurrence.id, date: occurrence.date })
		.from(occurrence)
		.where(eq(occurrence.id, beforeOccurrenceId))
		.get();
	const prev = lastTimeFor(
		db
			.select({ id: occurrence.id, date: occurrence.date, habitId: occurrence.habitId })
			.from(entry)
			.innerJoin(occurrence, eq(entry.occurrenceId, occurrence.id))
			.where(and(eq(entry.taskId, taskId), eq(occurrence.status, 'done')))
			.orderBy(desc(occurrence.date), desc(occurrence.finishedAt))
			.all()
			.filter((o) => !opts.without?.has(o.habitId)),
		occ,
		opts
	);
	if (!prev) return { id: null, values: [] };
	const rows = db
		.select({ values: entry.values, path: entry.path })
		.from(entry)
		.where(and(eq(entry.occurrenceId, prev.id), eq(entry.taskId, taskId)))
		.orderBy(asc(entry.sortOrder))
		.all();
	const placed = rows.filter((r) => r.path);
	const from = (some: typeof rows) => ({ id: prev.id, values: some.map((e) => e.values) });
	if (!path || !placed.length) return from(rows);
	// The place below the Slot: Slots differ between Variants, the parts and rounds don't.
	const tail = (p: string) => p.slice(slotOfPath(p).length);
	const same = placed.filter((r) => tail(r.path!) === tail(path));
	return from(same.length ? same : placed.filter((r) => r.path === placed[0].path));
}
