// Writing logs: done, skipped, undone, a value, a Task's sets, slips, cravings and notes.
// Today, the Day page, reminder buttons, quick-log links, keys and the MCP server all call
// these, so the rules (one-tap targets, "Same as last time", required fields, the past-day
// window) live in one place, and every change lands in the event log.
import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { craving, entry, habit, metric, occurrence, slip, slot, task, variant } from '../db/schema';
import { lastTimeOf, missingRequired, quickDone, reopen, sameAsLast, timeIn, userToday } from '../today';
import { clearDay, kidsDueOn, occurrenceOn } from '../backfill';
import { getSettings } from '../settings';
import { clockOf } from '../stats';
import { getDayNote, saveDayNote } from '../journal';
import { addMinutes, countTo, finishAs, progressForIds, targetsAt } from '../progress';
import { partsTotal, putParts, SPLIT, splitOf, type Parts, type Split } from '#lib/parts.ts';
import { positionsOf } from '../positions';
import { momentOpen, momentsOfDays, momentsOn, timesIn, type DayMoment } from '../moments';
import { place } from '#lib/engine/parts.ts';
import { isTick } from '#lib/engine/groups.ts';
import { parentOn } from '#lib/engine/tree.ts';
import { progressText } from '#lib/engine/progress.ts';
import { cueClock, stillAhead } from '#lib/engine/day.ts';
import { momentNow, momentWord } from '#lib/engine/moments.ts';
import type { LeftOpen } from '#lib/engine/rollup.ts';
import { NOTE_MAX, type ScheduleForm } from '#lib/forms.ts';
import { activeOptions, findOption, optionName } from '#lib/options.ts';
import { noteOf, withNote } from '#lib/row-note.ts';
import { KIND, kindNamed, kindOf, partners, seatsOf, SET_KINDS, setsIn } from '#lib/set-kind.ts';
import { failedOf, withFailure } from '#lib/to-failure.ts';
import { TURN, turnHere, turnOf, withTurn } from '#lib/set-turn.ts';
import type { Level } from '#lib/engine/streak.ts';
import { ActionError, canSeeHabit, requireScope, timeOf, type Actor } from './actor';
import { emit, lastEventOn } from './events';
import { changedSince, overtaken } from './waited';
import { buildDay, change, dayOf, findHabit, occurrenceFor, variantOf, type Day, type HabitRow, type OccRow } from './day';
import { restsOnly } from '../rest-days';
import { isRoutine, kidsOn, markedBy } from '../rollup';
import { settleAll, syncTree } from '../today';
import { worksOut } from '../worked-out';

export type DoneHow = 'auto' | 'targets' | 'same' | 'mark';
type Values = Record<string, unknown>;

export interface LogResult {
	habitId: string;
	habit: string;
	date: string;
	occurrenceId: string;
	/** 'none': not enough was done on a routine's past day, and that is no miss, so it has no such day (any more). */
	status: 'due' | 'done' | 'skipped' | 'missed' | 'none';
	level: Level | null;
	/** "3 of 6 glasses", "2 of 4 steps", or null. */
	progress: string | null;
	/** When a done day was finished (HH:MM), or null. */
	time: string | null;
	/** Required fields still empty: the log stays due until they are filled in. */
	missing?: string[];
	/** Nothing changed: it already was in that state. */
	already?: boolean;
	/** A routine's habits still open after its Done or Skip: one waits for its time today, needs values first, or is kept from this key. */
	left?: LeftOpen[];
	/** The times of a habit done several times a day, and which are logged; absent on the others. */
	times?: { time: string; done: boolean }[];
	/** What the call did that its words don't say, such as filling in a plan because there was no log to copy. */
	note?: string;
}

export const GONE = 'That log is gone.';
/** Where an Occurrence stands now, as actions report it. */
export function resultOf(occurrenceId: string, extra: Partial<LogResult> = {}): LogResult {
	const o = db
		.select({ occ: occurrence, habit: { id: habit.id, name: habit.name, accountId: habit.accountId } })
		.from(occurrence)
		.innerJoin(habit, eq(occurrence.habitId, habit.id))
		.where(eq(occurrence.id, occurrenceId))
		.get();
	if (!o) throw new ActionError('not_found', GONE);
	const p = o.occ.status === 'skipped' ? undefined : progressForIds([o.occ.id]).get(o.occ.id);
	const s = getSettings(o.habit.accountId);
	const moments = o.occ.status === 'skipped' ? [] : momentsOn(o.habit.accountId, o.occ);
	return {
		habitId: o.habit.id,
		habit: o.habit.name,
		date: o.occ.date,
		occurrenceId: o.occ.id,
		status: o.occ.status,
		// A done day without a level of its own was done at Target, as logs and History read it.
		level: o.occ.level ?? (o.occ.status === 'done' ? 'target' : null),
		progress: p ? progressText(p) : null,
		time: o.occ.status === 'done' ? clockOf(o.occ.finishedAt, o.occ.date, s.timeZone, s.dayStart) : null,
		...(moments.length ? { times: timesIn(moments) } : {}),
		...extra
	};
}

/** The same after a change that can leave the habit without the day: a Done or Skip on a routine, a note taken away. */
function standing(occ: OccRow, extra: Partial<LogResult> = {}): LogResult {
	if (db.select({ id: occurrence.id }).from(occurrence).where(eq(occurrence.id, occ.id)).get()) return resultOf(occ.id, extra);
	const { name } = db.select({ name: habit.name }).from(habit).where(eq(habit.id, occ.habitId)).get()!;
	return { habitId: occ.habitId, habit: name, date: occ.date, occurrenceId: occ.id, status: 'none', level: null, progress: null, time: null, ...extra };
}

const hasSlots = (occ: Pick<OccRow, 'variantId'>) =>
	!!(occ.variantId && db.select({ id: slot.id }).from(slot).where(eq(slot.variantId, occ.variantId)).get());

// ---------- one Occurrence (the app's buttons call these directly) ----------

/** Which of a day's moments a Done is about (engine/moments.ts): "HH:MM", null for the one with no time, or the whole day. */
export type DoneAt = string | null | 'all';
/** The same from a link or an assistant. */
export const doneTime = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|any|all)$/, 'Use a time like 20:00, any or all');
/** 'part': one of the day's moments was logged, and another is still open. */
export type DoneResult = 'done' | 'part' | 'needsInput' | 'gone';

/**
 * Done. `targets` logs the Slot targets at a level (one tap), `same` copies the last log,
 * `mark` keeps whatever is logged, and `auto` picks as a quick-log link does: the last log
 * when the habit has Tasks, else a plain done. A habit done several times a day logs one of its times: the one `at`
 * names, else today the one it is time for; a day that is over is logged whole.
 */
export function doneOcc(actor: Actor, occ: OccRow, how: DoneHow, level: Level | null, at?: DoneAt): DoneResult {
	const kids = routineKids(occ, actor);
	if (kids) {
		// A routine is done through the habits inside it: each one still open gets its one tap,
		// except one whose time today is still ahead (an evening pill at 5 AM): it stays due.
		const later = timesAhead(actor, occ.date, kids.map((k) => k.habit.id));
		inside(occ.id, () => {
			for (const k of kids) if (k.occ.status !== 'done' && k.occ.status !== 'skipped' && !later.has(k.habit.id)) doneOcc(actor, k.occ, oneTap(k.occ), level);
		});
		const now = recountRoutine(actor, occ);
		if (now?.status !== 'done') return 'needsInput';
		emit(actor, 'occurrence.done', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, level: now.level ?? null, how, ...via() } });
		return 'done';
	}
	const r = doneOne(actor, occ, how, level, at);
	syncAbove(actor, occ);
	return r;
}

/** A day finished by a tap that waited on a device was finished when it was tapped. */
function finishedThen(actor: Actor, occId: string) {
	if (actor.madeAt !== undefined) db.update(occurrence).set({ finishedAt: timeOf(actor) }).where(and(eq(occurrence.id, occId), eq(occurrence.status, 'done'))).run();
}

/** The moment of this day a Done logs, or the whole of it; 'ahead' when the next one is still to come. One the habit doesn't have is refused. */
function momentFor(actor: Actor, occ: OccRow, at: DoneAt | undefined): DayMoment | 'all' | 'ahead' {
	if (at === 'all') return at;
	const moments = momentsOn(actor.accountId, occ);
	if (at === undefined) {
		if (occ.date < userToday(actor.accountId, actor.tz) || !moments.some((m) => !m.done)) return 'all';
		return momentOpen(actor.accountId, occ, actor.tz, moments) ?? 'ahead';
	}
	const m = moments.find((x) => x.clock === at);
	if (!m) throw new ActionError('invalid', moments.length ? `It isn't done at ${momentWord(at)}. Its times: ${moments.map((x) => momentWord(x.clock)).join(', ')}.` : 'It is done in one go that day, so it takes no time.');
	return m;
}

function doneOne(actor: Actor, occ: OccRow, how: DoneHow, level: Level | null, at?: DoneAt): DoneResult {
	let r: DoneResult;
	const moment = how === 'mark' ? 'all' : momentFor(actor, occ, at);
	// Its times so far are logged, and the next is still to come: a tap too many logs nothing.
	if (moment === 'ahead') return 'part';
	// Nothing logged yet: all the log holds after this came from this one tap, which Undo takes away.
	const fresh = how !== 'mark' && !hasLog(occ.id);
	// What one tap wrote into a log that had something already: the Undo takes away those, and keeps the rest.
	const filled: number[] = [];
	// Where it takes a Task's last time from another habit's log, not from one this actor isn't shown.
	const kept = actor.hidden ?? actor.unshown;
	const without = kept?.has(occ.habitId) ? undefined : kept;
	if (how === 'mark') {
		db.update(occurrence)
			.set({ status: 'done', finishedAt: new Date(), level: level === 'target' ? null : level })
			.where(eq(occurrence.id, occ.id))
			.run();
		r = 'done';
	} else if (moment !== 'all') r = quickDone(occ.id, level, filled, moment.slotIds, without);
	else if (how === 'targets') r = quickDone(occ.id, level, filled, null, without);
	else if (how === 'same') r = sameAsLast(occ.id, filled, without);
	else r = hasSlots(occ) ? sameAsLast(occ.id, filled, without) : quickDone(occ.id, level, filled, null, without);
	if (r === 'part' && moment !== 'all') {
		const over = occ.date < userToday(actor.accountId, actor.tz);
		// Something was done after all, so a skip no longer stands: the day is open for its other times.
		if (occ.status === 'skipped' && !over) db.update(occurrence).set({ status: 'due', finishedAt: null }).where(eq(occurrence.id, occ.id)).run();
		emit(actor, 'log.saved', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, entries: filled.length, moment: moment.clock, ...via() } });
		if (over) finishIf(actor, occ, 'auto', how, false);
	}
	// A log that falls short of the habit's rule stays open today (missed on a past day).
	if (r === 'done' && finishAs(occ.id, userToday(actor.accountId, actor.tz)) !== 'done') return 'done';
	if (r === 'done') {
		finishedThen(actor, occ.id);
		const now = db.select({ level: occurrence.level }).from(occurrence).where(eq(occurrence.id, occ.id)).get();
		emit(actor, 'occurrence.done', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, level: now?.level ?? null, how, fresh, ...(!fresh && filled.length ? { filled } : {}), ...(fresh || filled.length ? { log: fingerprint(occ.id) } : {}), ...via() } });
	}
	return r;
}

/**
 * Whether Undo takes away what the log holds: the day was last done by one tap on an empty log
 * (one-tap Done, Same as last), with nothing saved since. For an Undo that doesn't say, such as
 * Today's row after a reload.
 */
export function undoClears(actor: Actor, occ: OccRow): boolean {
	const e = lastDone(actor, occ);
	return e?.data.fresh === true;
}

/** What a log holds, in short: the same on every device that has the same log. */
function fingerprint(occurrenceId: string): string {
	const held = db
		.select({ path: entry.path, order: entry.sortOrder, task: entry.taskId, values: sql<string>`${entry.values}` })
		.from(entry)
		.where(eq(entry.occurrenceId, occurrenceId))
		.orderBy(asc(entry.path), asc(entry.sortOrder), asc(entry.taskId), asc(entry.values))
		.all();
	return createHash('sha256').update(JSON.stringify(held)).digest('hex').slice(0, 16);
}

/**
 * The day's last change, when it was a Done of this log with nothing saved since. A log that isn't as that Done left it
 * was changed by something the event log doesn't tell of here, such as another device: an Undo leaves what it holds.
 */
function lastDone(actor: Actor, occ: OccRow) {
	const e = lastEventOn(actor.accountId, occ.habitId, occ.date, ['occurrence.done', 'log.saved', 'sets.logged', 'value.logged', 'occurrence.reopened', 'occurrence.restored']);
	if (e?.type !== 'occurrence.done' || e.data.occurrenceId !== occ.id) return null;
	return e.data.log === undefined || e.data.log === fingerprint(occ.id) ? e : null;
}

/** What one tap wrote into a started log, when that was the day's last change: an Undo takes away those. */
export function undoFilled(actor: Actor, occ: OccRow): number[] {
	const f = lastDone(actor, occ)?.data.filled;
	return Array.isArray(f) ? f.filter((x) => typeof x === 'number') : [];
}

/**
 * Skip. `keepLogged`: a routine leaves the habits inside it that have something logged as they
 * are, as skipping days in bulk does.
 */
export function skipOcc(actor: Actor, occ: OccRow, opts: { keepLogged?: boolean } = {}) {
	const kids = routineKids(occ, actor);
	// Skipping a routine skips the habits inside it that are still open; done ones stay done.
	inside(occ.id, () => {
		for (const k of kids ?? []) if (k.occ.status !== 'done' && k.occ.status !== 'skipped' && !(opts.keepLogged && hasLog(k.occ.id))) skipOcc(actor, k.occ, opts);
	});
	db.update(occurrence).set({ status: 'skipped', finishedAt: null, level: null }).where(eq(occurrence.id, occ.id)).run();
	if (kids) recountRoutine(actor, occ);
	else syncAbove(actor, occ);
	emit(actor, 'occurrence.skipped', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, ...via() } });
}

/** Something is logged in it: a value, a set, a tick. */
export const hasLog = (occurrenceId: string) => !!db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, occurrenceId)).get();

/**
 * Back to due; `clear` also removes what was logged (undoing a one-tap log). Undo on a routine
 * opens again only the habits inside it that its own Done or Skip marked, taking back what that
 * tap wrote; a habit done on its own stays done, and so does one kept from this key.
 */
export function reopenOcc(actor: Actor, occ: OccRow, clear: boolean) {
	const kids = isRoutine(occ.habitId, occ.date) ? within(actor, markedBy(actor.accountId, occ)) : null;
	inside(occ.id, () => {
		for (const k of kids ?? []) reopenOcc(actor, k.occ, k.occ.status === 'done' && undoClears(actor, k.occ));
	});
	openAbove(actor, occ, () => {
		reopen(occ.id, clear, clear ? [] : undoFilled(actor, occ));
		if (kids) recountRoutine(actor, occ);
		else syncAbove(actor, occ);
	});
	emit(actor, 'occurrence.reopened', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, cleared: clear } });
}

/** The habits inside a routine this actor's change reaches: a private one kept from it stays as it is, as when named itself. */
const within = <T extends { habit: { id: string } }>(actor: Actor | undefined, kids: T[]) => (actor?.hidden?.size ? kids.filter((k) => !actor.hidden!.has(k.habit.id)) : kids);

/** For a routine's day: the habits inside it that have a log that day. Null for any other habit, or a day none of them is due. */
function routineKids(occ: OccRow, actor?: Actor) {
	if (!isRoutine(occ.habitId, occ.date)) return null;
	// A past day: habits inside that were due and never logged are marked with it too.
	if (actor && occ.date < userToday(actor.accountId, actor.tz)) kidsDueOn(actor.accountId, occ.habitId, occ.date);
	const kids = kidsOn(occ.habitId, occ.date).filter((k) => !k.occ.extra);
	return kids.length ? within(actor, kids) : null;
}

/**
 * The habits whose time is still ahead today, each with that time: a cue time, the start of its part of the day, or
 * the next of its times when it is done several times a day. Empty for any other day, since a past day's times have all come.
 */
export function timesAhead(actor: Actor, date: string, habitIds: string[]): Map<string, string> {
	const out = new Map<string, string>();
	if (!habitIds.length || date !== userToday(actor.accountId, actor.tz)) return out;
	const s = getSettings(actor.accountId);
	const now = timeIn(actor.tz || s.timeZone);
	const days = db.select().from(occurrence).where(and(eq(occurrence.date, date), inArray(occurrence.habitId, habitIds))).all();
	const several = momentsOfDays(actor.accountId, days);
	for (const h of db.select({ id: habit.id, cue: habit.cue }).from(habit).where(inArray(habit.id, habitIds)).all()) {
		const mine = several.get(days.find((o) => o.habitId === h.id)?.id ?? '');
		const at = mine ? (momentNow(mine, now, s.dayStart ?? '00:00') ?? mine.find((m) => !m.done))?.clock : cueClock(h.cue, s.ranges);
		if (at && stillAhead(at, now, s.dayStart ?? '00:00')) out.set(h.id, at);
	}
	return out;
}

/** What a routine's day still has open: each habit inside, with its time when that is still ahead today. Empty for any other habit. */
export function leftOpen(actor: Actor, occ: Pick<OccRow, 'habitId' | 'date'>): LeftOpen[] {
	if (!isRoutine(occ.habitId, occ.date)) return [];
	const kids = kidsOn(occ.habitId, occ.date);
	const open = (actor.quiet ? within(actor, kids) : kids).filter((k) => !k.occ.extra && (k.occ.status === 'due' || k.occ.status === 'missed'));
	const later = timesAhead(actor, occ.date, open.map((k) => k.habit.id));
	return open.map((k) => ({ habit: actor.hidden?.has(k.habit.id) ? 'A private habit' : k.habit.name, at: later.get(k.habit.id) ?? null }));
}

/** A habit inside a routine done with the routine: its last log copied when it has one, else its targets. */
function oneTap(occ: OccRow): DoneHow {
	if (!hasSlots(occ)) return 'mark';
	const before = db
		.select({ id: occurrence.id })
		.from(occurrence)
		.innerJoin(entry, eq(entry.occurrenceId, occurrence.id))
		.where(and(eq(occurrence.habitId, occ.habitId), eq(occurrence.status, 'done')))
		.get();
	return before ? 'same' : 'targets';
}

/**
 * While a routine marks the habits inside it, they don't each judge it again: it is judged once
 * after. Each mark says which routine day made it (`via`), so its Undo takes back only those.
 */
const marking: string[] = [];
function inside(routineOcc: string, run: () => void) {
	marking.push(routineOcc);
	try {
		run();
	} finally {
		marking.pop();
	}
}
const via = (): { via?: string } => (marking.length ? { via: marking[marking.length - 1] } : {});

/** The groups and routines a habit was in on a day, and those they were in. */
function above(occ: Pick<OccRow, 'habitId' | 'date'>): string[] {
	const above = new Set<string>();
	for (let id: string | null = occ.habitId; id; ) {
		const h = db.select({ parentId: habit.parentId, earlierParents: habit.earlierParents }).from(habit).where(eq(habit.id, id)).get();
		id = (h && parentOn(h.parentId, h.earlierParents, occ.date)) ?? null;
		if (id && above.has(id)) break;
		if (id) above.add(id);
	}
	return [...above];
}

/** A habit inside a group or a routine (now, or on days it kept) changed: the days it counts toward are judged again. */
function syncAbove(actor: Actor, occ: OccRow) {
	const over = marking.length ? [] : above(occ);
	if (!over.length) return;
	countAnew(over, occ.date);
	syncTree(actor.accountId, userToday(actor.accountId, actor.tz));
}

/**
 * Takes back a log (`run`). A routine's day that was done or skipped by what is in it is open again with it where nothing
 * else in it was due, or it would stay as it came out: the habit ignores days nobody logged, so its own day went.
 */
function openAbove(actor: Actor, occ: Pick<OccRow, 'habitId' | 'date'>, run: () => void) {
	const over = marking.length ? [] : above(occ);
	const days = (which: SQL) => (over.length ? db.select({ id: occurrence.id }).from(occurrence).where(and(inArray(occurrence.habitId, over), eq(occurrence.date, occ.date), inArray(occurrence.status, ['done', 'skipped']), which)).all().map((o) => o.id) : []);
	const led = days(isNotNull(occurrence.rollup));
	run();
	if (!led.length) return;
	const today = userToday(actor.accountId, actor.tz);
	const settled = () => occ.date < today && settleAll(actor.accountId, today);
	settled();
	const left = days(isNull(occurrence.rollup)).filter((id) => led.includes(id));
	if (!left.length) return;
	openDays(left);
	settled();
}
const openDays = worksOut((ids: string[]) => void db.update(occurrence).set({ status: 'due', level: null, finishedAt: null }).where(inArray(occurrence.id, ids)).run());

/**
 * A routine's day off that was only there for its note is judged again: something is logged on it now. It keeps the plan
 * it had, which is none, and that says so on other devices too (see keepDaysOff).
 */
function countAnew(routines: string[], date: string) {
	const onlyNoted = and(eq(occurrence.status, 'due'), eq(occurrence.extra, true), isNotNull(occurrence.notes), isNull(occurrence.rollup));
	db.update(occurrence).set({ rollup: { done: 0, total: 0 }, goals: sql`coalesce(${occurrence.goals}, '{}')` }).where(and(inArray(occurrence.habitId, routines), eq(occurrence.date, date), onlyNoted)).run();
}

/** The routine's day counted again from the habits inside it. One still open on a day that is over is judged first: until then it wouldn't count at all. */
function recountRoutine(actor: Actor, occ: OccRow) {
	const today = userToday(actor.accountId, actor.tz);
	countAnew([occ.habitId], occ.date);
	if (occ.date < today && kidsOn(occ.habitId, occ.date).some((k) => k.occ.status === 'due' && !k.occ.extra)) settleAll(actor.accountId, today);
	else syncTree(actor.accountId, today);
	return db.select({ status: occurrence.status, level: occurrence.level }).from(occurrence).where(eq(occurrence.id, occ.id)).get();
}

/**
 * A past day's log taken away: back to missed if it was due, else gone. A routine's day is the
 * days of the habits inside it, so theirs are taken away too.
 */
export function clearOcc(actor: Actor, day: Pick<Day, 'habit' | 'schedule' | 'date' | 'today'>) {
	openAbove(actor, { habitId: day.habit.id, date: day.date }, () => clearOne(actor, day.habit.id, day.schedule, day.date, day.today));
}

function clearOne(actor: Actor, habitId: string, schedule: ScheduleForm, date: string, today: string) {
	const occ = db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();
	if (occ && isRoutine(habitId, date))
		for (const k of within(actor, kidsOn(habitId, date))) {
			const s = db.select({ schedule: habit.schedule }).from(habit).where(eq(habit.id, k.habit.id)).get()?.schedule;
			if (!k.occ.extra && s) clearOne(actor, k.habit.id, s as ScheduleForm, date, today);
		}
	clearDay(actor.accountId, habitId, schedule, date, today);
	if (occ) emit(actor, 'occurrence.cleared', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id } });
}

/** The level a log is kept at now. */
const levelNow = (occId: string) => db.select({ level: occurrence.level }).from(occurrence).where(eq(occurrence.id, occId)).get()?.level ?? null;

/**
 * A habit's one number, counted from Today: +1 or −1 (`by`), or put at a number (`to`: a past day filled in in one go).
 * Reaching the target finishes it; going over a most reopens it.
 */
export function countOcc(actor: Actor, occ: OccRow, change: { by: 1 | -1 } | { to: number }) {
	const today = userToday(actor.accountId, actor.tz);
	const plus = 'by' in change;
	let before = 0;
	const r = countTo(occ.id, (was, step) => ((before = was), plus ? was + change.by * step : change.to), today);
	if (!r) return null;
	const ended = occ.date < today;
	const more = r.value > before || (!plus && r.value === before);
	const how = plus ? 'plus' : 'amount';
	emit(actor, 'value.logged', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, value: plus ? change.by : r.value, total: r.value, how } });
	if (r.done && (more || ended) && occ.status !== 'done') {
		finishedThen(actor, occ.id);
		emit(actor, 'occurrence.done', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, level: levelNow(occ.id), how } });
	}
	if (!r.done && (!more || r.less || ended) && occ.status === 'done')
		emit(actor, 'occurrence.reopened', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, cleared: false } });
	return r;
}

/** +1 (or −1) toward a habit's one target, from Today. */
export const plusOcc = (actor: Actor, occ: OccRow, by: 1 | -1) => countOcc(actor, occ, { by });

/**
 * The focus timer's minutes, added to the log's time field (or taken off, for an Undo, with a negative number). Reaching
 * the field's target finishes the log; minutes taken off below it reopen it.
 */
export function focusOcc(actor: Actor, occ: OccRow, minutes: number, split?: Parts) {
	const today = userToday(actor.accountId, actor.tz);
	const r = addMinutes(occ.id, minutes, today, split);
	if (!r) return null;
	const ended = occ.date < today;
	emit(actor, 'value.logged', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, value: r.added, total: r.value, how: 'focus' } });
	if (r.done && (minutes > 0 || ended) && occ.status !== 'done') {
		finishedThen(actor, occ.id);
		emit(actor, 'occurrence.done', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, level: levelNow(occ.id), how: 'focus' } });
	}
	if (!r.done && (minutes < 0 || r.less || ended) && occ.status === 'done')
		emit(actor, 'occurrence.reopened', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, cleared: false } });
	return r;
}

// ---------- by habit and day (keys, links, the MCP server) ----------

/**
 * The habit's log on the day, to log into. A Variant asked for is the one it is logged as: a past day with nothing in it
 * yet takes it, as its row there offers, and any other log that is another Variant's is refused, not logged as that one.
 */
function act(day: Day, actor: Actor, opts: { extra?: boolean; variant?: string | null }) {
	const occ = occurrenceFor(actor, day, opts);
	const want = opts.variant ? variantOf(day.habit.id, opts.variant) : null;
	if (!want || occ.variantId === want.id) return occ;
	const row = () => db.select().from(occurrence).where(eq(occurrence.id, occ.id)).get()!;
	const now = day.past && occurrenceOn(actor.accountId, day.habit, day.date, want.id) ? row() : occ;
	if (now.variantId === want.id) return now;
	const is = now.variantId ? db.select({ name: variant.name }).from(variant).where(eq(variant.id, now.variantId)).get()?.name : null;
	throw new ActionError('conflict', `${day.habit.name}'s log on ${day.date} is for ${is ?? 'another Variant'}, so it can't be logged as ${want.name}. Leave variant out to log ${is ?? 'that one'}.`);
}

/** Done on a habit done several times a day: one of its times, or all of them. */
function logMoment(actor: Actor, occ: OccRow, moments: DayMoment[], input: { level?: Level | null; time?: string | null }): LogResult {
	const at = input.time === 'any' ? null : (input.time ?? undefined);
	if (at !== undefined && at !== 'all' && moments.find((m) => m.clock === at)?.done) return resultOf(occ.id, { already: true });
	const r = doneOcc(actor, occ, 'targets', input.level ?? null, at);
	if (r === 'needsInput') {
		const one = at === 'all' ? null : (moments.find((m) => m.clock === at) ?? momentOpen(actor.accountId, occ, actor.tz, moments));
		const required = missingRequired(occ.id);
		const empty = (one ? [one] : moments).flatMap((m) => m.empty);
		return resultOf(occ.id, { missing: required.length ? required : db.select({ name: task.name }).from(task).where(inArray(task.id, empty)).all().map((t) => t.name) });
	}
	// Those it was time for were logged already, and the next is still to come.
	const now = resultOf(occ.id);
	const times = timesIn(momentsOn(actor.accountId, db.select().from(occurrence).where(eq(occurrence.id, occ.id)).get()!));
	const next = r === 'part' && times.every((t, i) => t.done === moments[i].done) ? times.find((t) => !t.done) : undefined;
	return next ? { ...now, already: true, note: `Nothing was logged: its next time is ${next.time}. Give time to log that one now.` } : now;
}

export function logDone(
	actor: Actor,
	input: { habit: string; date?: string | null; how?: DoneHow; level?: Level | null; extra?: boolean; variant?: string | null; time?: string | null }
): LogResult {
	requireScope(actor, 'log');
	const day = buildDay(actor, input.habit, input.date);
	return change(actor, day, () => {
		const occ = act(day, actor, input);
		if (occ.status === 'done') {
			// Done already: a level given is the only change, as picking it on the finished log screen would be. Values and time stay.
			if (input.level && input.level !== (occ.level ?? 'target') && !isRoutine(occ.habitId, occ.date)) {
				db.update(occurrence).set({ level: input.level === 'target' ? null : input.level }).where(eq(occurrence.id, occ.id)).run();
				const entries = db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, occ.id)).all().length;
				emit(actor, 'log.saved', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, entries } });
				return resultOf(occ.id);
			}
			return resultOf(occ.id, { already: true });
		}
		const how = input.how ?? 'auto';
		const moments = how === 'mark' ? [] : momentsOn(actor.accountId, occ);
		if (moments.length || input.time) return logMoment(actor, occ, moments, input);
		// Same as last needs a last time, as its button on Today does; a plain Done fills in the plan, and says so.
		const first = (how === 'same' || how === 'auto') && hasSlots(occ) && !hasLog(occ.id) && !isRoutine(occ.habitId, occ.date) && !lastTimeOf(occ.habitId, occ);
		if (first && how === 'same') {
			const v = occ.variantId ? db.select({ name: variant.name }).from(variant).where(eq(variant.id, occ.variantId)).get()?.name : null;
			throw new ActionError('invalid', `${day.habit.name}${v ? ` (${v})` : ''} has no earlier log to copy. Log its values, or use how: targets to log its plan.`);
		}
		const r = doneOcc(actor, occ, how, input.level ?? null);
		if (r === 'gone') throw new ActionError('not_found', `${day.habit.name} has nothing to log.`);
		// A tick is all a tick can say: only numbers it filled in are worth a word.
		const filledIn = first && db.select({ values: entry.values }).from(entry).where(eq(entry.occurrenceId, occ.id)).all().some((e) => Object.values(e.values as Values).some((v) => typeof v === 'number'));
		if (r !== 'needsInput') return resultOf(occ.id, filledIn ? { note: "There was no earlier log to copy, so this was filled in from the plan's targets and each Task's own last log." } : {});
		const left = leftOpen(actor, occ);
		if (left.length) return standing(occ, { left });
		const missing = missingRequired(occ.id);
		// Nothing it needs is empty (its fields are optional and there was no log to copy): a call without a value means
		// done, as Today's quick log would let it finish with them blank.
		if (!missing.length && doneOcc(actor, occ, 'mark', input.level ?? null) === 'done') return resultOf(occ.id);
		return resultOf(occ.id, { missing });
	});
}

export function logSkip(actor: Actor, input: { habit: string; date?: string | null; extra?: boolean }, opts: { keepLogged?: boolean } = {}): LogResult {
	requireScope(actor, 'log');
	const day = buildDay(actor, input.habit, input.date);
	return change(actor, day, () => {
		const occ = act(day, actor, input);
		if (occ.status === 'skipped') {
			if (!restsOnly(actor.accountId, occ)) return resultOf(occ.id, { already: true });
			// Opened first: only a change is on record as something a person did.
			db.update(occurrence).set({ status: 'due' }).where(eq(occurrence.id, occ.id)).run();
		}
		skipOcc(actor, occ, opts);
		// A routine this didn't skip whole says what it left, such as a private habit kept from this key.
		const now = standing(occ);
		const left = now.status === 'skipped' ? [] : leftOpen(actor, occ);
		return left.length ? { ...now, left } : now;
	});
}

export function logUndo(actor: Actor, input: { habit: string; date?: string | null; clear?: boolean }): LogResult | { habit: string; date: string; status: 'none' } {
	requireScope(actor, 'log');
	const day = buildDay(actor, input.habit, input.date);
	const onDay = () => db.select().from(occurrence).where(and(eq(occurrence.habitId, day.habit.id), eq(occurrence.date, day.date))).get();
	const occ = onDay();
	const already = occ?.status === 'due' && !input.clear;
	if (occ)
		change(actor, day, () => {
			if (day.past && input.clear) clearOcc(actor, day);
			else if (!already) reopenOcc(actor, occ, !!input.clear);
		});
	// Read once the days are counted again: until then, a past day opened again can be gone or still to be judged.
	const now = onDay();
	return now ? resultOf(now.id, already ? { already } : {}) : { habit: day.habit.name, date: day.date, status: 'none' };
}

// ---------- fields ----------

/** One place in a day's log (see engine/parts.ts): a Slot's Task, or a Task inside it. */
interface TaskInLog {
	taskId: string;
	path: string;
	name: string;
	/** "Circuit › Push-ups" for a Task inside another; its name at the top. */
	label: string;
	/** The place it is inside, and its round there when that place repeats. */
	parent: string | null;
	round: number | null;
	kids: number;
	metrics: (typeof metric.$inferSelect)[];
	/** Targets at the log's level, falling back to Target. */
	targets: Record<string, number>;
}

/** Every place in a day's log, top down, with the Task auto-filled Slots picked that day. */
function tasksOf(occ: OccRow): TaskInLog[] {
	const out: TaskInLog[] = [];
	const byPath = new Map<string, TaskInLog>();
	for (const p of positionsOf(occ)) {
		const t = db.select({ name: task.name }).from(task).where(eq(task.id, p.taskId)).get();
		if (!t) continue;
		const up = p.parent ? byPath.get(p.parent) : undefined;
		const it: TaskInLog = {
			taskId: p.taskId,
			path: p.path,
			name: t.name,
			label: up ? `${up.label} › ${t.name}` : t.name,
			parent: p.parent,
			round: p.round?.n ?? null,
			kids: p.kids,
			metrics: db.select().from(metric).where(and(eq(metric.taskId, p.taskId), eq(metric.archived, false))).orderBy(asc(metric.sortOrder)).all(),
			targets: targetsAt(p, occ.level)
		};
		byPath.set(p.path, it);
		out.push(it);
	}
	return out;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s*(›|>|\/)\s*/g, ' › ');
/** The places a Task reference names: by Task id, its path, "Circuit › Push-ups", or its name. */
const placesOf = (tasks: TaskInLog[], ref: string): TaskInLog[] => {
	for (const test of [(t: TaskInLog) => t.taskId === ref || t.path === ref, (t: TaskInLog) => norm(t.label) === norm(ref), (t: TaskInLog) => norm(t.name) === norm(ref)]) {
		const hit = tasks.filter(test);
		if (hit.length) return hit;
	}
	return [];
};

const numeric = (type: string) => type === 'number' || type === 'count' || type === 'duration';

/** A value checked against its field's type: numbers, Yes or no, one of the options, or text. */
function checkValue(actor: Actor, m: typeof metric.$inferSelect, v: unknown): unknown {
	if (v === null) return null;
	if (numeric(m.type)) {
		const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
		if (!Number.isFinite(n) || Math.abs(n) > 1e9) throw new ActionError('invalid', `${m.name} takes a number.`);
		return n;
	}
	if (m.type === 'checkbox') {
		if (typeof v === 'boolean') return v;
		if (v === 1 || v === 'true' || v === 'yes' || v === '1') return true;
		if (v === 0 || v === 'false' || v === 'no' || v === '0') return false;
		throw new ActionError('invalid', `${m.name} takes true or false.`);
	}
	// A Choice takes an option by id or by name, and stores the id.
	if (m.type === 'choice') {
		const c = findOption(m.choices, String(v));
		if (!c) throw new ActionError('invalid', `${m.name} is one of: ${activeOptions(m.choices).map((o) => o.name).join(', ')}.`);
		return c.id;
	}
	// Text fields can hold journal entries: private, like notes.
	requireScope(actor, 'notes');
	if (typeof v !== 'string') throw new ActionError('invalid', `${m.name} takes text.`);
	return v.slice(0, NOTE_MAX);
}

/** The parts of a log's time as they are given for a Choice that picks several: each option, by id or name, with its time. */
function partsGiven(m: typeof metric.$inferSelect, given: Values): Parts {
	if (m.type !== 'choice' || !m.several) throw new ActionError('invalid', `${m.name} takes one value${m.type === 'choice' ? ': it picks one option' : ''}.`);
	return Object.fromEntries(Object.entries(given).map(([k, n]) => {
		const c = findOption(m.choices, k);
		if (!c) throw new ActionError('invalid', `${m.name} picks from: ${activeOptions(m.choices).map((o) => o.name).join(', ')}.`);
		if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1e9) throw new ActionError('invalid', `${m.name}: give each option its time as a number, 0 for none (${c.name}).`);
		return [c.id, n];
	}));
}
/** Once-per-log values with their parts put in: the Task's one time field holds at least what they add up to, as on the log screen. */
function withGiven(t: TaskInLog, values: Values, split: Split): Values {
	const times = t.metrics.filter((m) => m.type === 'duration' && !m.repeats);
	const time = times.length === 1 ? times[0] : null;
	let out = values;
	for (const [id, p] of Object.entries(split)) {
		const sum = partsTotal(p);
		if (time && typeof values[time.id] === 'number' && (values[time.id] as number) < sum) throw new ActionError('invalid', `${time.name} is ${values[time.id]}, less than the ${sum} its parts add up to.`);
		out = putParts(out, id, p, (t.metrics.find((m) => m.id === id)?.choices ?? []).map((c) => c.id), time?.id ?? null);
	}
	return out;
}
/** Once-per-log values with others over them: a Choice given anew loses the parts it had. */
function over(was: Values, given: Values): Values {
	const parts = { ...Object.fromEntries(Object.entries(splitOf(was)).filter(([id]) => !(id in given))), ...splitOf(given) };
	const { [SPLIT]: _, ...rest } = { ...was, ...given };
	return Object.keys(parts).length ? { ...rest, [SPLIT]: parts } : rest;
}

function fieldList(tasks: TaskInLog[], repeats: boolean) {
	return [...new Set(tasks.flatMap((t) => t.metrics.filter((m) => m.repeats === repeats).map((m) => `${t.label}: ${m.name}${m.unit ? ` (${m.unit})` : ''}`)))];
}

/**
 * Finish when it reached its target, or every step is done; a one-step log is done once
 * something is in it. Never while a required field is still empty.
 */
function reached(occId: string): boolean {
	if (missingRequired(occId).length) return false;
	const p = progressForIds([occId]).get(occId);
	if (!p) return true;
	// A most (less is better) isn't reached before the day ends: it is judged then, or when finished.
	return p.kind === 'amount' ? !p.less && p.value >= p.target : p.done >= p.total;
}

/**
 * After a value or a Task is logged: finish the log when asked to, or when it reached its
 * target. A day that is over is judged by the habit's rule, as Finish on the log page and
 * settling judge it: done when what is logged counts (it reached the Minimum, or anything is
 * logged with no Minimum), missed when it falls short. A required field still empty keeps it
 * open either way, unless `finish` is 'yes'. A log done already is judged again: corrected
 * down from its target (`full`: it held all of it before) it is open again today, as a step
 * back on Today leaves it, and counts to its Target; a day that is over, or one finished short, goes by the habit's rule.
 */
function finishIf(actor: Actor, occ: OccRow, finish: 'auto' | 'yes' | 'no', how: string, full: boolean) {
	const now = db.select({ status: occurrence.status }).from(occurrence).where(eq(occurrence.id, occ.id)).get();
	if (!now) return;
	const today = userToday(actor.accountId, actor.tz);
	if (now.status === 'done') {
		if (finish !== 'yes' && full && occ.date >= today && !reached(occ.id)) db.update(occurrence).set({ status: 'due', finishedAt: null, level: null }).where(eq(occurrence.id, occ.id)).run();
		else if (finishAs(occ.id, today) === 'done') return;
		emit(actor, 'occurrence.reopened', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, cleared: false } });
		return;
	}
	if (finish === 'no') return;
	const over = occ.date < today && (now.status === 'due' || now.status === 'missed' || restsOnly(actor.accountId, { ...occ, ...now }));
	if (finish === 'yes' || reached(occ.id) || (over && !missingRequired(occ.id).length)) {
		db.update(occurrence).set({ status: 'done', finishedAt: new Date() }).where(eq(occurrence.id, occ.id)).run();
		if (finishAs(occ.id, today) !== 'done') return;
		emit(actor, 'occurrence.done', { habitId: occ.habitId, date: occ.date, data: { occurrenceId: occ.id, level: levelNow(occ.id), how } });
	}
}

/**
 * Log one value: "add 250 ml of water", "20 minutes of Spanish", "mood: Good". Numbers are
 * added to what is logged so far, or replace it, as `mode` says or else the field's sameDay. With no field named, it is the
 * habit's one number with a target (as +1 on Today uses), or its only number.
 */
export function logValue(
	actor: Actor,
	input: {
		habit: string;
		date?: string | null;
		value: number | string | boolean;
		field?: string | null;
		task?: string | null;
		mode?: 'add' | 'set';
		finish?: 'auto' | 'yes' | 'no';
		extra?: boolean;
		variant?: string | null;
	}
): LogResult & { field: string; value: unknown; previous: unknown; unit: string; target: number | null } {
	requireScope(actor, 'log');
	const day = buildDay(actor, input.habit, input.date);
	return change(actor, day, () => {
		const occ = act(day, actor, input);
		// One place per Task: the first, as a single value is logged once.
		let tasks = tasksOf(occ).filter((t, i, all) => all.findIndex((x) => x.taskId === t.taskId) === i);
		if (input.task) {
			const t = placesOf(tasks, input.task)[0];
			if (!t) throw new ActionError('not_found', `${day.habit.name} has no Task called “${input.task}” on ${day.date}.`);
			tasks = [t];
		}
		const single = tasks.flatMap((t) => t.metrics.filter((m) => !m.repeats).map((m) => ({ t, m })));
		let pick: { t: TaskInLog; m: typeof metric.$inferSelect } | undefined;
		if (input.field) {
			pick = single.find((x) => x.m.id === input.field) ?? single.find((x) => norm(x.m.name) === norm(input.field!));
			if (!pick) {
				const perSet = tasks.flatMap((t) => t.metrics.filter((m) => m.repeats && (m.id === input.field || norm(m.name) === norm(input.field!))));
				if (perSet.length) throw new ActionError('invalid', `${perSet[0].name} is logged per set: use log_task with sets.`);
				throw new ActionError('not_found', `No field called “${input.field}”. Fields: ${fieldList(tasks, false).join(', ') || 'none'}.`);
			}
		} else {
			const nums = single.filter((x) => numeric(x.m.type));
			const withTarget = nums.filter((x) => (x.t.targets[x.m.id] ?? 0) > 0);
			pick = withTarget.length === 1 ? withTarget[0] : nums.length === 1 ? nums[0] : undefined;
			if (!pick)
				throw new ActionError('invalid', `Say which field to log. Fields: ${fieldList(tasks, false).join(', ') || 'none (this habit has nothing to fill in: use log_done)'}.`);
		}
		const { t, m } = pick;
		const given = checkValue(actor, m, input.value);
		let value = given;
		const mine = db.select().from(entry).where(eq(entry.occurrenceId, occ.id)).orderBy(asc(entry.sortOrder)).all();
		const summary = (place(positionsOf(occ), mine).at.get(t.path) ?? []).find((e) => (e.values as Values)._summary);
		const before = summary ? (summary.values as Values)[m.id] : undefined;
		// Without a mode, the field says: a second coffee adds up, a second weigh-in replaces the first.
		if (numeric(m.type) && (input.mode ?? m.sameDay ?? 'add') === 'add' && typeof before === 'number')
			value = Math.round((before + (value as number)) * 1000) / 1000;
		// Taking off more than there is leaves none; only a plain number goes below zero.
		if (typeof value === 'number' && m.type !== 'number') value = Math.max(0, value);
		const full = occ.status === 'done' && reached(occ.id);
		db.transaction((tx) => {
			if (summary) tx.update(entry).set({ values: { ...(summary.values as Values), [m.id]: value }, path: t.path }).where(eq(entry.id, summary.id)).run();
			else
				tx.insert(entry)
					.values({ id: randomUUID(), occurrenceId: occ.id, taskId: t.taskId, path: t.path, values: { [m.id]: value, _summary: true }, sortOrder: mine.length })
					.run();
		});
		emit(actor, 'value.logged', {
			habitId: occ.habitId,
			date: occ.date,
			data: { occurrenceId: occ.id, taskId: t.taskId, metricId: m.id, value: m.type === 'text' ? null : given, total: m.type === 'text' ? null : value }
		});
		finishIf(actor, occ, input.finish ?? 'auto', 'value', full);
		const target = t.targets[m.id] ?? null;
		const shown = (v: unknown) => (v === undefined || v === null ? null : m.type === 'text' ? '(saved)' : m.type === 'choice' ? optionName(m.choices, v) : v);
		return { ...resultOf(occ.id), field: `${t.label}: ${m.name}`, value: shown(value), previous: shown(before), unit: numeric(m.type) ? (m.unit ?? '') : '', target };
	});
}

/**
 * Log a Task in a day's log: its sets ("3 × 8 at 80 kg"), its once-per-log values and ticks
 * of the steps inside it. A Task inside another is named "Circuit › Push-ups"; in a Circuit
 * that repeats, `round` says which round (by default the first with nothing logged yet).
 * Replaces what was logged at that place unless `replace` is false, which adds the sets after
 * the ones already there. Fields are named by id or name.
 */
export function logTask(
	actor: Actor,
	input: {
		habit: string;
		date?: string | null;
		task: string;
		round?: number | null;
		sets?: Values[];
		values?: Values;
		ticks?: string[];
		replace?: boolean;
		finish?: 'auto' | 'yes' | 'no';
		extra?: boolean;
		variant?: string | null;
	}
): LogResult & { task: string; sets: number } {
	requireScope(actor, 'log');
	const day = buildDay(actor, input.habit, input.date);
	return change(actor, day, () => {
		const occ = act(day, actor, input);
		const tasks = tasksOf(occ);
		const all = db.select().from(entry).where(eq(entry.occurrenceId, occ.id)).orderBy(asc(entry.sortOrder)).all();
		const { at } = place(positionsOf(occ), all);
		let places = placesOf(tasks, input.task);
		if (!places.length) {
			const names = [...new Set(tasks.map((x) => x.label))];
			throw new ActionError('not_found', `${day.habit.name} has no Task called “${input.task}” on ${day.date}. Tasks: ${names.join(', ') || 'none'}.`);
		}
		if (input.round != null) {
			places = places.filter((x) => x.round === input.round);
			if (!places.length) throw new ActionError('not_found', `${input.task} has no round ${input.round} on ${day.date}.`);
		}
		const t = places.find((x) => !at.get(x.path)?.length) ?? places[0];
		const fieldOf = (k: string, repeats: boolean) => {
			const m = t.metrics.find((x) => x.id === k) ?? t.metrics.find((x) => norm(x.name) === norm(k));
			if (!m) throw new ActionError('not_found', `${t.name} has no field “${k}”. Fields: ${t.metrics.map((x) => x.name).join(', ') || 'none'}.`);
			if (m.repeats !== repeats)
				throw new ActionError('invalid', repeats ? `${m.name} is logged once, not per set: put it in values.` : `${m.name} is logged per set: put it in sets.`);
			return m;
		};
		const toValues = (raw: Values, repeats: boolean): Values => {
			let split: Values = {};
			const values = Object.fromEntries(Object.entries(raw).flatMap(([k, v]): [string, unknown][] => {
				const m = fieldOf(k, repeats);
				if (v === null || typeof v !== 'object') return [[m.id, checkValue(actor, m, v)]];
				const parts = partsGiven(m, v as Values);
				if (!Object.keys(parts).length) return [[m.id, null]];
				split = { ...split, [m.id]: parts };
				return [];
			}));
			return withGiven(t, values, split as Split);
		};
		// "note" beside a set's values is the note on that set, unless the Task has a field called that.
		const beside = (word: string) => (k: string) => norm(k) === word && !t.metrics.some((m) => m.repeats && norm(m.name) === word);
		const isNote = beside('note');
		// So are "kind", what the set is where it is no set of its own, "failure", that it went to failure, and "superset",
		// whose turn it is where it is done in turns with another Task's.
		const isKind = beside('kind');
		const isFailure = beside('failure');
		const isTurn = beside('superset');
		/** Whose turns the other Tasks' sets of this log are. */
		const supersets = tasks.filter((x) => x.path !== t.path).flatMap((x) => {
			const turn = turnHere((at.get(x.path) ?? []).filter((e) => !(e.values as Values)._summary).map((e) => e.values as Values));
			return turn ? [{ label: x.label, turn }] : [];
		});
		const given = (input.sets ?? []).slice(0, 100).flatMap((raw) => {
			const values = toValues(Object.fromEntries(Object.entries(raw).filter(([k]) => ![isNote, isKind, isFailure, isTurn].some((is) => is(k)))), true);
			const note = Object.entries(raw).find(([k]) => isNote(k))?.[1];
			if (note !== undefined) requireScope(actor, 'notes');
			if (note && (typeof note !== 'string' || !Object.keys(values).length)) throw new ActionError('invalid', 'A note on a set is text, sent with that set\'s values.');
			const kind = Object.entries(raw).find(([k]) => isKind(k))?.[1];
			if (kind && (typeof kind !== 'string' || !kindNamed(norm(kind)))) throw new ActionError('invalid', `“kind” of a set is one of ${SET_KINDS.map((x) => `"${x.id}"`).join(', ')}. Leave it out for a set of its own.`);
			if (kind && Object.keys(values).length) values[KIND] = norm(kind as string);
			const failure = Object.entries(raw).find(([k]) => isFailure(k))?.[1];
			if (failure != null && typeof failure !== 'boolean') throw new ActionError('invalid', '“failure” of a set is true or false: whether it went to failure.');
			const turn = Object.entries(raw).find(([k]) => isTurn(k))?.[1];
			const said = typeof turn === 'string' ? turnOf({ [TURN]: turn.trim().toUpperCase() }) : null;
			if (turn && !said) throw new ActionError('invalid', '“superset” of a set is a letter for the superset and the Task\'s place in it: "A1" for the first Task, "A2" for the one done in turns with it.');
			if (said && values[KIND]) throw new ActionError('invalid', `“superset” goes on a set of its own, not on a “${values[KIND]}”.`);
			const taken = said && supersets.find((x) => x.turn.group === said.group && x.turn.nth === said.nth);
			if (taken) throw new ActionError('invalid', `${said!.group}${said!.nth} is ${taken.label} in this log already. Give ${t.label} another place in the superset.`);
			return Object.keys(values).length ? [{ values, note: note as string | null | undefined, failure: failure as boolean | null | undefined, turn: turn === undefined ? undefined : said }] : [];
		});
		const single = toValues(input.values ?? {}, false);
		// Steps: the tick-only places right inside this one. A tick goes to the first one not ticked yet.
		const steps = tasks.filter((x) => x.parent === t.path && !x.kids && !x.metrics.length);
		const ticked = new Set(steps.filter((x) => at.get(x.path)?.length).map((x) => x.path));
		const ticks = (input.ticks ?? []).map((ref) => {
			const named = steps.filter((x) => x.taskId === ref || norm(x.name) === norm(ref));
			if (!named.length) throw new ActionError('not_found', `${t.name} has no step called “${ref}”. Steps: ${[...new Set(steps.map((x) => x.name))].join(', ') || 'none'}.`);
			const s = named.find((x) => !ticked.has(x.path)) ?? named[0];
			ticked.add(s.path);
			return s;
		});
		// A plain Yes or no Task (no fields, nothing inside) is ticked by logging it at all.
		const yesNo = !t.metrics.length && !t.kids;
		if (!given.length && !Object.keys(single).length && !ticks.length && !yesNo)
			throw new ActionError('invalid', `Send sets, values or ticks for ${t.label}.`);

		const group = at.get(t.path) ?? [];
		const oldSets = group.filter((e) => !(e.values as Values)._summary && !isTick(e.values as Values)).map((e) => e.values as Values);
		const oldSingle = (group.find((e) => (e.values as Values)._summary)?.values ?? {}) as Values;
		const replace = input.replace ?? true;
		// Done again without a word on it, a set keeps its note, that it went to failure, and the superset it was done in.
		const were = partners(given.map((x) => x.values), oldSets);
		const sets = given.map(({ values, note, failure, turn }, i) => {
			const was = replace ? (oldSets[were[i]] ?? {}) : {};
			const own = values[KIND] ? null : turn === undefined ? turnOf(was) : turn;
			return withNote(withFailure(withTurn(values, own), failure ?? (failure === undefined && failedOf(was))), note ?? (note === undefined ? noteOf(was) : ''));
		});
		const nextSets = replace ? sets : [...oldSets, ...sets];
		const seats = seatsOf(nextSets);
		const loose = nextSets.findIndex((v, i) => kindOf(v)?.hangs && !seats[i].part);
		if (loose >= 0) throw new ActionError('invalid', `A “${kindOf(nextSets[loose])!.id}” hangs on the set right before it, and there is none: leave its “kind” out.`);
		const keptSingle = Object.fromEntries(Object.entries(oldSingle).filter(([k]) => k !== '_summary'));
		const nextSingle = replace && Object.keys(single).length ? single : over(keptSingle, single);
		const newGroup: Values[] = [...nextSets, ...(Object.keys(nextSingle).length ? [{ ...nextSingle, _summary: true }] : [])];
		if (yesNo) newGroup.splice(0, newGroup.length, { done: true });
		const newTicks = ticks.filter((s) => !at.get(s.path)?.length);
		const first = group.length ? all.indexOf(group[0]) : all.length;
		const rest = all.filter((e) => !group.includes(e));
		const cut = rest.filter((e) => all.indexOf(e) < first).length;
		const order: ({ id: string } | { taskId: string; path: string; values: Values })[] = [
			...rest.slice(0, cut),
			...newGroup.map((values) => ({ taskId: t.taskId, path: t.path, values })),
			...newTicks.map((s) => ({ taskId: s.taskId, path: s.path, values: { done: true } })),
			...rest.slice(cut)
		];
		const full = occ.status === 'done' && reached(occ.id);
		db.transaction((tx) => {
			if (group.length) tx.delete(entry).where(inArray(entry.id, group.map((e) => e.id))).run();
			order.forEach((e, i) => {
				if ('id' in e) tx.update(entry).set({ sortOrder: i }).where(eq(entry.id, e.id)).run();
				else tx.insert(entry).values({ id: randomUUID(), occurrenceId: occ.id, taskId: e.taskId, path: e.path, values: e.values, sortOrder: i }).run();
			});
		});
		emit(actor, 'sets.logged', {
			habitId: occ.habitId,
			date: occ.date,
			data: { occurrenceId: occ.id, taskId: t.taskId, path: t.path, sets: setsIn(nextSets).length, replaced: replace, ticks: ticks.length }
		});
		finishIf(actor, occ, input.finish ?? 'auto', 'task', full);
		return { ...resultOf(occ.id), task: t.label, sets: setsIn(nextSets).length };
	});
}

// ---------- break habits ----------

const clip = (v: string | null | undefined, n: number) => (v ?? '').trim().slice(0, n) || null;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d(?=$|:)/;
/** A time of day given with a slip or a craving, as HH:MM; none when it is left out. One that isn't a time is refused, not dropped. */
function timeGiven(given?: string | null): string | null {
	if (!given?.trim()) return null;
	const m = CLOCK.exec(given.trim());
	if (!m) throw new ActionError('invalid', `“${given}” is not a time of day. Use HH:MM, 00:00 to 23:59.`);
	return m[0];
}

function breakHabit(actor: Actor, ref: string): HabitRow {
	const h = findHabit(actor, ref);
	if (h.direction !== 'break') throw new ActionError('invalid', `${h.name} is a build habit: log it as done instead.`);
	return h;
}

/** A feeling given by id or by name, as the id of one of the habit's feelings. */
function feelingOf(h: HabitRow, given: string | null | undefined): string | null {
	if (!given?.trim()) return null;
	const f = findOption(h.triggers, given);
	if (!f) throw new ActionError('invalid', `The feeling is one of: ${activeOptions(h.triggers).map((o) => o.name).join(', ') || "none (add feelings to the habit first)"}.`);
	return f.id;
}

export function addSlip(
	actor: Actor,
	input: { habit: string; date?: string | null; count?: number; time?: string | null; place?: string | null; feeling?: string | null; withWhom?: string | null; notes?: string | null },
	/** A slip today with no time is stamped with the time now; the app's forms send their own. */
	opts: { stampNow?: boolean } = {}
) {
	requireScope(actor, 'log');
	if (input.notes) requireScope(actor, 'notes');
	const h = breakHabit(actor, input.habit);
	const { date, today } = dayOf(actor, input.date);
	if (date < h.startDate) throw new ActionError('invalid', `${h.name} started on ${h.startDate}.`);
	const count = input.count ?? 1;
	if (!Number.isInteger(count) || count < 1 || count > 1000) throw new ActionError('invalid', 'Count must be a whole number from 1 to 1000.');
	const time = timeGiven(input.time) ?? (date === today && (opts.stampNow ?? true) ? timeIn(actor.tz ?? getSettings(actor.accountId).timeZone) : null);
	const id = randomUUID();
	db.insert(slip)
		.values({
			id,
			habitId: h.id,
			date,
			count,
			notes: clip(input.notes, NOTE_MAX),
			time,
			place: clip(input.place, 120),
			feeling: feelingOf(h, input.feeling),
			withWhom: clip(input.withWhom, 120)
		})
		.run();
	emit(actor, 'slip.logged', { habitId: h.id, date, data: { slipId: id, count } });
	const today2 = db.select({ count: slip.count }).from(slip).where(and(eq(slip.habitId, h.id), eq(slip.date, date))).all();
	return { slipId: id, habitId: h.id, habit: h.name, date, count, slipsThatDay: today2.reduce((n, s) => n + s.count, 0) };
}

/** Take a slip back. Returns the removed row, so the app can offer Undo. */
export function removeSlip(actor: Actor, slipId: string) {
	requireScope(actor, 'log');
	const row = db
		.select({ s: slip })
		.from(slip)
		.innerJoin(habit, eq(slip.habitId, habit.id))
		.where(and(eq(slip.id, slipId), eq(habit.accountId, actor.accountId)))
		.get();
	if (!row || !canSeeHabit(actor, row.s.habitId)) throw new ActionError('not_found', 'No such slip.');
	db.delete(slip).where(eq(slip.id, row.s.id)).run();
	emit(actor, 'slip.removed', { habitId: row.s.habitId, date: row.s.date, data: { slipId: row.s.id } });
	return row.s;
}

export function resistCraving(actor: Actor, input: { habit: string; date?: string | null; time?: string | null }) {
	requireScope(actor, 'log');
	const h = breakHabit(actor, input.habit);
	const { date, today } = dayOf(actor, input.date);
	const id = randomUUID();
	if (date < h.startDate) throw new ActionError('invalid', `${h.name} started on ${h.startDate}.`);
	const time = timeGiven(input.time) ?? (date === today ? timeIn(actor.tz ?? getSettings(actor.accountId).timeZone) : null);
	db.insert(craving).values({ id, habitId: h.id, date, time }).run();
	emit(actor, 'craving.resisted', { habitId: h.id, date, data: { cravingId: id } });
	return { cravingId: id, habitId: h.id, habit: h.name, date };
}

/** Take a resisted craving back. Returns the removed row. */
export function removeCraving(actor: Actor, cravingId: string) {
	requireScope(actor, 'log');
	const row = db
		.select({ c: craving })
		.from(craving)
		.innerJoin(habit, eq(craving.habitId, habit.id))
		.where(and(eq(craving.id, cravingId), eq(habit.accountId, actor.accountId)))
		.get();
	if (!row || !canSeeHabit(actor, row.c.habitId)) throw new ActionError('not_found', 'No such craving.');
	db.delete(craving).where(eq(craving.id, row.c.id)).run();
	emit(actor, 'craving.removed', { habitId: row.c.habitId, date: row.c.date, data: { cravingId: row.c.id } });
	return row.c;
}

// ---------- notes ----------

/** The day note (Settings → Journal). Notes are private: the notes scope, and every habit. */
export function writeDayNote(actor: Actor, input: { date?: string | null; text: string; append?: boolean }) {
	requireScope(actor, 'notes');
	if (actor.habitIds) throw new ActionError('forbidden', 'Day notes need a key that may see every habit.');
	const { date } = dayOf(actor, input.date);
	const old = input.append ? getDayNote(actor.accountId, date) : '';
	const text = old.trim() ? `${old.trimEnd()}\n\n${input.text}` : input.text;
	saveDayNote(actor.accountId, date, text);
	emit(actor, 'note.saved', { date, data: { kind: 'day' } });
	return { date, length: Math.min(text.length, NOTE_MAX) };
}

/** The note on a habit's log for a day. */
export function writeLogNote(actor: Actor, input: { habit: string; date?: string | null; text: string; append?: boolean; extra?: boolean }) {
	requireScope(actor, 'notes');
	requireScope(actor, 'log');
	const day = buildDay(actor, input.habit, input.date);
	const occ = occurrenceFor(actor, day, { extra: input.extra ?? true });
	const old = input.append ? (occ.notes ?? '') : '';
	const text = (old.trim() ? `${old.trimEnd()}\n\n${input.text}` : input.text).slice(0, NOTE_MAX);
	if (!input.append && text.trim() !== (occ.notes ?? '').trim() && changedSince(actor, occ, ['note.saved', 'log.saved', 'occurrence.done'], (e) => e.type !== 'occurrence.done' || e.data.how === 'log')) throw overtaken();
	const put = () => db.update(occurrence).set({ notes: text.trim() ? text : null }).where(eq(occurrence.id, occ.id)).run();
	// Without its note a day can have nothing in it any more.
	if (day.past && occ.notes && !text.trim()) change(actor, day, put);
	else put();
	emit(actor, 'note.saved', { habitId: occ.habitId, date: occ.date, data: { kind: 'log', occurrenceId: occ.id } });
	return standing(occ);
}

/** Today for this actor. */
export const todayFor = (actor: Actor) => userToday(actor.accountId, actor.tz);
