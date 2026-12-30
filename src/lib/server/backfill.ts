// Logging past days: what a past day looked like, and changing it after the fact.
// A past log counts exactly like one made on the day: streaks, the chain and stats read
// Occurrences by date, so they pick it up as soon as it is saved.
import { and, asc, eq, inArray, isNotNull, lte, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from './db';
import { entry, habit, occurrence, task, variant } from './db/schema';
import { PATH_RE } from '#lib/engine/parts.ts';
import { dueOn, isGroup, type Schedule } from '#lib/engine/schedule.ts';
import { followDue, insideAt, isRoutine } from './rollup';
import { parentOn } from '#lib/engine/tree.ts';
import { carriesOver, dependsOnHistory, isRealDate, logWindow, variantFor, type LogWindow } from '#lib/engine/backfill.ts';
import { scheduleStartBy } from '#lib/engine/unlogged.ts';
import { pauseOn } from '#lib/engine/pause.ts';
import { NOTE_MAX, time as clock, type ScheduleForm } from '#lib/forms.ts';
import { createOccurrence, history, pausesOf, pickForVariant, recount, reopen, scheduleAt } from './today';
import { getSettings } from './settings';
import { counts } from '#lib/engine/scoring.ts';
import { occurrenceIdOf } from './ids';
import { worksOut } from './worked-out';
import { byName } from './db/order';

type HabitRow = typeof habit.$inferSelect;

/** May this account still change build habits on `date`? */
export function windowFor(accountId: string, date: string, today: string): LogWindow {
	return logWindow(date, today, getSettings(accountId).pastDays);
}

const allActive = (accountId: string) =>
	db
		.select()
		.from(habit)
		.where(and(eq(habit.accountId, accountId), eq(habit.archived, false)))
		.orderBy(asc(habit.sortOrder), asc(byName))
		.all();

const activeHabits = (accountId: string, date: string) => allActive(accountId).filter((h) => h.startDate <= date);

export const rowOn = (habitId: string, date: string) =>
	db
		.select()
		.from(occurrence)
		.where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date)))
		.get();

const entryCount = (occurrenceId: string) =>
	db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, occurrenceId)).all().length;

/**
 * Start a habit earlier, from `date`: its start date moves back, and so does its schedule's
 * own start (by whole cycles, so planned days keep their Variant). Due days from then on that
 * nobody logs count as missed, unless the habit ignores them.
 */
export function startFrom(h: HabitRow, date: string) {
	if (date >= h.startDate) return;
	const earlier = h.earlierSchedules?.length ? [...h.earlierSchedules] : null;
	// The oldest plan covers the new days; with no history that is the schedule itself.
	if (earlier) earlier[0] = { ...earlier[0], schedule: scheduleStartBy(earlier[0].schedule, date) };
	const schedule = h.schedule && !earlier ? scheduleStartBy(h.schedule as Schedule, date) : h.schedule;
	db.update(habit)
		.set({
			startDate: date,
			schedule,
			earlierSchedules: earlier,
			// Count the days before the old start too.
			settledThrough: null,
			limit: h.limit && !h.limit.earlier && h.limit.start > date ? { ...h.limit, start: date } : h.limit
		})
		.where(eq(habit.id, h.id))
		.run();
}

/**
 * Build habits (not trackers) that were due on `date` and have no log: a miss, or a day the app wasn't
 * opened. Habits that carry over (frequency targets, waiting rotations) never miss a day,
 * so they are left out.
 */
export function unloggedOn(accountId: string, date: string, without?: ReadonlySet<string>): string[] {
	const pauses = pausesOf(accountId);
	return activeHabits(accountId, date)
		.filter((h) => {
			// A tracker asks, but a day it wasn't logged is nothing to catch up on.
			if (h.direction !== 'build' || !h.schedule || !counts(h) || without?.has(h.id)) return false;
			// A routine's day is the habits inside it, which are listed themselves (as the days block counts).
			if (isRoutine(h.id, date)) return false;
			const schedule = scheduleAt(h, date);
			if (carriesOver(schedule, date) || pauseOn(pauses, h.id, date)) return false;
			const occ = rowOn(h.id, date);
			if (occ) return occ.status === 'missed' || occ.status === 'due';
			return !!dueOn(schedule, history(h.id, date), date, followDue(h.id, schedule, date));
		})
		.map((h) => h.name);
}

/**
 * The Occurrence of a habit on a past day, created (as due) when there is none. A chosen
 * Variant replaces the planned one while nothing is logged yet.
 */
export function occurrenceOn(accountId: string, h: HabitRow, date: string, chosen: string | null) {
	const schedule = scheduleAt(h, date);
	const ids = db.select({ id: variant.id }).from(variant).where(and(eq(variant.habitId, h.id), eq(variant.archived, false))).orderBy(asc(variant.sortOrder)).all().map((v) => v.id);
	const pick = chosen && ids.includes(chosen) ? chosen : null;
	const existing = rowOn(h.id, date);
	if (existing) {
		if (pick && pick !== existing.variantId && existing.status !== 'done' && !entryCount(existing.id)) {
			db.update(occurrence)
				.set({ variantId: pick, picks: pickForVariant(accountId, pick, existing) })
				.where(eq(occurrence.id, existing.id))
				.run();
			return rowOn(h.id, date)!;
		}
		return existing;
	}
	const past = history(h.id, date);
	const pd = followDue(h.id, schedule, date);
	const v = pick ?? variantFor(schedule, past, date, ids, pd);
	// A day nothing was due is an extra: a rotation that skips ahead keeps its calendar.
	return v ? createOccurrence(accountId, h.id, v, date, !dueOn(schedule, past, date, pd)) : null;
}

/**
 * The habits inside a routine that were due on a past day and have no log yet get one (as
 * due), so the routine's Done or Skip that day reaches them too. So it does one that takes its days from the routine
 * and was opened by hand before the routine had this one. One in the archive now had the days before it went there.
 */
export function kidsDueOn(accountId: string, parentId: string, date: string) {
	const pauses = pausesOf(accountId);
	const started = db.select().from(habit).where(and(eq(habit.accountId, accountId), lte(habit.startDate, date), or(eq(habit.archived, false), isNotNull(habit.away)))).orderBy(asc(habit.sortOrder), asc(byName)).all();
	for (const h of started) {
		if (parentOn(h.parentId, h.earlierParents, date) !== parentId || h.direction !== 'build' || !h.schedule || isGroup(h.schedule as Schedule)) continue;
		const row = rowOn(h.id, date);
		if ((row && !(row.extra && row.status === 'due')) || pauseOn(pauses, h.id, date)) continue;
		const schedule = scheduleAt(h, date);
		if (!dueOn(schedule, history(h.id, date), date, followDue(h.id, schedule, date))) continue;
		if (row) db.update(occurrence).set({ extra: false }).where(eq(occurrence.id, row.id)).run();
		else occurrenceOn(accountId, h, date, null);
	}
}

/** What today's Occurrence was planned as, for schedules a past log can change. */
export function planOfToday(habitId: string, schedule: ScheduleForm, today: string): string | null {
	return dependsOnHistory(schedule as Schedule, today) ? dueOn(schedule as Schedule, history(habitId, today), today) : null;
}

/**
 * After a past day changes, today may no longer be due, or due with another Variant: a
 * weekly target was met by the late log, or a rotation moved on. Today's Occurrence is
 * planned again, but only if the schedule made it, nothing is in it yet (no value, no note), and the
 * plan really changed. A rotation started early by hand is left alone.
 */
export const replanToday = worksOut(function replanToday(accountId: string, habitId: string, schedule: ScheduleForm, today: string, before: string | null) {
	if (!before || !dependsOnHistory(schedule as Schedule, today)) return;
	const occ = rowOn(habitId, today);
	if (!occ || occ.status !== 'due' || occ.variantId !== before || occ.notes || entryCount(occ.id)) return;
	const after = dueOn(schedule as Schedule, history(habitId, today), today);
	if (after === before) return;
	if (!after) db.delete(occurrence).where(eq(occurrence.id, occ.id)).run();
	else db.update(occurrence).set({ variantId: after, picks: pickForVariant(accountId, after, occ) }).where(eq(occurrence.id, occ.id)).run();
});

/**
 * Take a past day's log away: back to missed if the schedule had it due, otherwise the
 * day goes back to having nothing (a day off, a pause, a frequency target).
 */
export function clearDay(accountId: string, habitId: string, schedule: ScheduleForm, date: string, today: string) {
	const occ = rowOn(habitId, date);
	if (!occ) return;
	reopen(occ.id, true);
	recount(accountId, habitId, schedule, date, today);
}

// ---------- Undo: a copy of a day's log, taken before a change ----------

const numbers = z.record(z.string(), z.number()).nullable();
const slotGoals = z.record(
	z.string().uuid(),
	z.object({
		sortOrder: z.number().int().optional(),
		taskId: z.string().uuid().nullable(),
		sets: z.number().int().nullable(),
		targets: numbers,
		minTargets: numbers,
		stretchTargets: numbers,
		minSets: z.number().int().nullable().optional(),
		stretchSets: z.number().int().nullable().optional(),
		fromLevel: z.enum(['minimum', 'target', 'stretch']).nullable().optional(),
		time: clock.nullable().optional()
	})
);
const daySchema = z.object({
	habitId: z.string().uuid(),
	date: z.string().refine(isRealDate),
	occ: z
		.object({
			variantId: z.string().uuid().nullable(),
			status: z.enum(['due', 'done', 'skipped', 'missed']),
			level: z.enum(['minimum', 'target', 'stretch']).nullable(),
			notes: z.string().max(NOTE_MAX).nullable(),
			picks: z.record(z.string(), z.string()).nullable(),
			finishedAt: z.number().nullable(),
			extra: z.boolean().default(false),
			// The plan it kept (see keepGoals), so an Undo of a clear brings that back too. Absent in older copies.
			goals: slotGoals.nullable().optional(),
			kept: slotGoals.nullable().optional(),
			entries: z
				.array(z.object({ taskId: z.string().uuid(), path: z.string().regex(PATH_RE).nullable().default(null), values: z.record(z.string(), z.unknown()) }))
				.max(1000)
		})
		.nullable()
});
/** A routine's day carries the days of the habits inside it: its Done, Skip and Undo mark them too. */
const snapshotSchema = daySchema.extend({ below: z.array(daySchema).max(200).optional() });
export type Snapshot = z.infer<typeof snapshotSchema>;
type DaySnapshot = z.infer<typeof daySchema>;

/** Whether two copies of a day say the same, besides the plan it kept: a plan kept or changed since doesn't make it another day. */
export function sameLog(a: Snapshot, b: Snapshot): boolean {
	const logged = ({ occ, below, ...day }: Snapshot): unknown => ({ ...day, occ: occ && { ...occ, goals: undefined, kept: undefined }, below: below?.map(logged) });
	return JSON.stringify(logged(a)) === JSON.stringify(logged(b));
}

/** A copy of one habit's day: its Occurrence and Entries, or null when there is none. */
export function snapshot(habitId: string, date: string): Snapshot {
	const below = insideRoutine(habitId, date).map((id) => daySnapshot(id, date));
	return below.length ? { ...daySnapshot(habitId, date), below } : daySnapshot(habitId, date);
}

/** The habits inside a routine on a day, at any depth (none for any other habit). */
export function insideRoutine(habitId: string, date: string): string[] {
	if (!isRoutine(habitId, date)) return [];
	const out: string[] = [];
	const walk = (id: string, depth: number) => {
		for (const k of insideAt(id, date, { archived: true })) {
			if (out.includes(k.id)) continue;
			out.push(k.id);
			if (depth < 20 && out.length < 200) walk(k.id, depth + 1);
		}
	};
	walk(habitId, 0);
	return out.slice(0, 200);
}

function daySnapshot(habitId: string, date: string): DaySnapshot {
	const occ = rowOn(habitId, date);
	return {
		habitId,
		date,
		occ: occ
			? {
					variantId: occ.variantId,
					status: occ.status,
					level: occ.level ?? null,
					notes: occ.notes,
					picks: occ.picks ?? null,
					finishedAt: occ.finishedAt ? occ.finishedAt.getTime() : null,
					extra: occ.extra,
					goals: occ.goals ?? null,
					kept: occ.kept ?? null,
					entries: db
						.select({ taskId: entry.taskId, path: entry.path, values: entry.values })
						.from(entry)
						.where(eq(entry.occurrenceId, occ.id))
						.orderBy(asc(entry.sortOrder))
						.all()
				}
			: null
	};
}

/** Put a day back the way a snapshot had it. Only this account's habit, Variants and Tasks. */
export function restore(accountId: string, raw: unknown): boolean {
	const parsed = snapshotSchema.safeParse(raw);
	if (!parsed.success) return false;
	// The habits inside a routine first, then the routine, which is judged from them.
	for (const kid of parsed.data.below ?? []) restoreDay(accountId, kid);
	return restoreDay(accountId, parsed.data);
}

/**
 * Put back the days a routine's Done or Skip changed: only those still as it left them, so what was
 * logged since stays.
 */
export function restoreUnchanged(accountId: string, rawBefore: unknown, rawAfter: unknown): boolean {
	const before = snapshotSchema.safeParse(rawBefore);
	const after = snapshotSchema.safeParse(rawAfter);
	if (!before.success || !after.success) return false;
	const { below: was = [], ...own } = before.data;
	const { below: left = [], ...ownLeft } = after.data;
	for (const b of was) {
		const a = left.find((x) => x.habitId === b.habitId && x.date === b.date);
		if (a && !sameLog(a, b) && sameLog(a, daySnapshot(b.habitId, b.date))) restoreDay(accountId, b);
	}
	if (sameLog(ownLeft, daySnapshot(own.habitId, own.date))) restoreDay(accountId, own);
	return true;
}

function restoreDay(accountId: string, snap: DaySnapshot): boolean {
	const h = db.select().from(habit).where(and(eq(habit.id, snap.habitId), eq(habit.accountId, accountId))).get();
	if (!h) return false;
	const existing = rowOn(h.id, snap.date);
	const o = snap.occ;
	if (!o) {
		if (existing) db.delete(occurrence).where(eq(occurrence.id, existing.id)).run();
		return true;
	}
	if (o.variantId && !db.select().from(variant).where(and(eq(variant.id, o.variantId), eq(variant.habitId, h.id))).get())
		return false;
	const taskIds = [...new Set([...o.entries.map((e) => e.taskId), ...Object.values(o.picks ?? {})])];
	if (
		taskIds.length &&
		db.select({ id: task.id }).from(task).where(and(inArray(task.id, taskIds), eq(task.accountId, accountId))).all().length !==
			taskIds.length
	)
		return false;
	db.transaction((tx) => {
		const fields = {
			variantId: o.variantId,
			status: o.status,
			level: o.level === 'target' ? null : o.level,
			notes: o.notes,
			picks: o.picks,
			finishedAt: o.finishedAt ? new Date(o.finishedAt) : o.status === 'done' ? new Date() : null,
			extra: o.extra,
			...(o.goals !== undefined ? { goals: o.goals } : {}),
			...(o.kept !== undefined ? { kept: o.kept } : {})
		};
		let id = existing?.id;
		if (id) {
			tx.update(occurrence).set(fields).where(eq(occurrence.id, id)).run();
			tx.delete(entry).where(eq(entry.occurrenceId, id)).run();
		} else {
			id = occurrenceIdOf(h.id, snap.date);
			tx.insert(occurrence).values({ id, habitId: h.id, date: snap.date, ...fields }).run();
		}
		o.entries.forEach((e, i) =>
			tx.insert(entry).values({ id: randomUUID(), occurrenceId: id!, taskId: e.taskId, path: e.path, values: e.values, sortOrder: i }).run()
		);
	});
	return true;
}
