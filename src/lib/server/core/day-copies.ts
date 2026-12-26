// A habit's day as a person reads it, and copies of days that put them back. Log tools answer a
// day before and after with stateOf; log_many and log_undo keep a copy of every day they change,
// before and after (the Day page's own copy, see backfill.ts), under one undo id, and log_restore
// puts back each day still as the change left it, keeping any day logged since.
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import { db } from '../db';
import { habit, occurrence, undoSnapshot } from '../db/schema';
import { restore, snapshot, type Snapshot } from '../backfill';
import { syncTree, userToday } from '../today';
import type { Level } from '#lib/engine/streak.ts';
import { ActionError, canSeeHabit, requireScope, type Actor } from './actor';
import { buildDay, change, dayOf, findHabit } from './day';
import { emit } from './events';
import { resultOf } from './log';

const KEEP_MS = 24 * 3600_000;

// ---------- a day as a person reads it ----------

/** Where a habit's day stands: its status (none: no log), level, progress and the time it was finished. */
export interface DayState {
	status: 'none' | 'due' | 'done' | 'skipped' | 'missed';
	level: Level | null;
	progress: string | null;
	time: string | null;
}

export function stateOf(actor: Actor, habitId: string, date: string): DayState {
	const o = db.select({ id: occurrence.id }).from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();
	if (!o) return { status: 'none', level: null, progress: null, time: null };
	const r = resultOf(o.id);
	return { status: r.status, level: r.level, progress: r.progress, time: r.time };
}

// ---------- copies of days, under one undo id ----------

interface Day {
	habitId: string;
	date: string;
}
interface Kept {
	before: Snapshot;
	after: Snapshot;
}
interface LogBatch {
	logs: Kept[];
	summary: string;
	undone?: boolean;
}

export const dayKey = (d: Day) => `${d.habitId}@${d.date}`;
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Run a change to these days and keep a copy of each one before and after, under one undo id for
 * log_restore. Null when nothing changed. Call it inside the change's own transaction.
 */
export function withDayCopies<T>(actor: Actor, days: Day[], summary: string, run: () => T): { result: T; undo: string | null } {
	const unique = [...new Map(days.map((d) => [dayKey(d), d])).values()];
	const before = unique.map((d) => snapshot(d.habitId, d.date));
	const result = run();
	return { result, undo: keepCopies(actor, before, summary) };
}

/** Keep these days as they were before a change, beside how it left them, under one undo id. Null when none changed. */
export function keepCopies(actor: Actor, before: Snapshot[], summary: string): string | null {
	const logs = before.map((b) => ({ before: b, after: snapshot(b.habitId, b.date) })).filter((k) => !same(k.before, k.after));
	if (!logs.length) return null;
	const id = randomUUID();
	db.delete(undoSnapshot).where(lt(undoSnapshot.createdAt, new Date(Date.now() - KEEP_MS))).run();
	db.insert(undoSnapshot).values({ id, accountId: actor.accountId, data: { logs, summary } satisfies LogBatch }).run();
	return id;
}

interface DayKept {
	day: Kept;
}
/**
 * Keep one day as it was and as it is now, for the Undo of an Undo or of Clear the log. Apart from the copies takeBack goes
 * through: taking a change back is no change to take back again. The page holds only its id, so nothing a private habit's
 * log said goes to it.
 */
export function keepDay(actor: Actor, before: Snapshot): string {
	const id = randomUUID();
	db.delete(undoSnapshot).where(lt(undoSnapshot.createdAt, new Date(Date.now() - KEEP_MS))).run();
	db.insert(undoSnapshot).values({ id, accountId: actor.accountId, data: { day: { before, after: snapshot(before.habitId, before.date) } } satisfies DayKept }).run();
	return id;
}
/** The day an id kept; null when it is gone, or no longer as it was left (`changed`). */
export function keptDay(actor: Actor, id: string): { before: Snapshot; changed: boolean } | null {
	const row = db.select().from(undoSnapshot).where(and(eq(undoSnapshot.id, id), eq(undoSnapshot.accountId, actor.accountId))).get();
	const kept = (row?.data as DayKept | undefined)?.day;
	return kept ? { before: kept.before, changed: !same(kept.after, snapshot(kept.before.habitId, kept.before.date)) } : null;
}

/** What a copy says of a day besides the plan it kept: a plan changed since doesn't make it another day. */
const logOf = (s: Snapshot) => ({ ...s, occ: s.occ && { ...s.occ, goals: null, kept: null } });

/**
 * Take back the last change to a habit's day that kept a copy (a tap on Today, a finished past day, a log tool): the day
 * is put back exactly as it was before it, what was logged then included. Only while the day is still as that change left
 * it, so nothing logged since is lost. With `id`, that change and no other. False when there is no such copy.
 */
export function takeBack(actor: Actor, day: Day, id?: string): boolean {
	const now = snapshot(day.habitId, day.date);
	const rows = db
		.select()
		.from(undoSnapshot)
		.where(and(eq(undoSnapshot.accountId, actor.accountId), gt(undoSnapshot.createdAt, new Date(Date.now() - KEEP_MS)), id ? eq(undoSnapshot.id, id) : undefined))
		.orderBy(desc(undoSnapshot.createdAt))
		.all();
	for (const row of rows) {
		const b = row.data as LogBatch;
		if (!Array.isArray(b?.logs) || b.undone) continue;
		const k = b.logs.find((x) => x.after.habitId === day.habitId && x.after.date === day.date && same(logOf(x.after), logOf(now)));
		if (!k) continue;
		const today = userToday(actor.accountId, actor.tz);
		const put = () => restore(actor.accountId, k.before);
		if (!(day.date < today ? change(actor, buildDay(actor, day.habitId, day.date), put) : put())) continue;
		if (day.date >= today) syncTree(actor.accountId, today);
		emit(actor, 'occurrence.restored', { habitId: day.habitId, date: day.date });
		return true;
	}
	return false;
}

/** Put back every day an undo id kept that is still as the change left it; a day logged since stays as it is. */
export function restoreLogs(actor: Actor, id: string) {
	requireScope(actor, 'log');
	const row = db.select().from(undoSnapshot).where(and(eq(undoSnapshot.id, id), eq(undoSnapshot.accountId, actor.accountId))).get();
	const b = row?.data as LogBatch | undefined;
	if (!row || !Array.isArray(b?.logs) || Date.now() - row.createdAt.getTime() > KEEP_MS || !b.logs.every((k) => canSeeHabit(actor, k.before.habitId))) throw new ActionError('not_found', 'No logs with that undo id to put back (they are kept for a day).');
	if (b.undone) throw new ActionError('conflict', 'Those logs were already put back.');
	const name = (habitId: string) => db.select({ name: habit.name }).from(habit).where(eq(habit.id, habitId)).get()?.name ?? 'A deleted habit';
	const today = userToday(actor.accountId, actor.tz);
	// Which days are still as the change left them, looked at before any is put back.
	const ready = b.logs.filter((k) => same(snapshot(k.after.habitId, k.after.date), k.after));
	const restored: { habit: string; date: string; now: DayState }[] = [];
	const kept: string[] = b.logs.filter((k) => !ready.includes(k)).map((k) => `${name(k.before.habitId)} on ${k.before.date}: logged again since, so it stays as it is`);
	db.transaction(() => {
		for (const k of [...ready].reverse()) {
			const { habitId, date } = k.before;
			const put = () => restore(actor.accountId, k.before);
			let ok: boolean;
			try {
				// A past day changes what is due today and which days count as missed: both are worked out again, as the Day page does.
				ok = date < today ? change(actor, buildDay(actor, habitId, date), put) : put();
			} catch (e) {
				if (!(e instanceof ActionError)) throw e;
				kept.push(`${name(habitId)} on ${date}: ${e.message}`);
				continue;
			}
			if (!ok) {
				kept.push(`${name(habitId)} on ${date}: its Variant or Tasks changed since`);
				continue;
			}
			emit(actor, 'occurrence.restored', { habitId, date });
			restored.push({ habit: name(habitId), date, now: stateOf(actor, habitId, date) });
		}
		// Nothing put back leaves the copies as they are, for another try.
		if (restored.length) db.update(undoSnapshot).set({ data: { ...b, undone: true } }).where(eq(undoSnapshot.id, id)).run();
	});
	return { restored: restored.reverse(), kept };
}

/**
 * A log tool's answer with the day as it was before the call (before) and whether the call changed
 * anything (changed). With `keepAs` (what the change was), the day is kept for log_restore and the answer carries its undo id.
 */
export function answered<R extends object>(
	actor: Actor,
	habitRef: string,
	date: string | null | undefined,
	run: () => R,
	keepAs?: string
): R & { before: DayState; changed: boolean; undo?: string | null } {
	const habitId = findHabit(actor, habitRef).id;
	const day = dayOf(actor, date).date;
	const before = stateOf(actor, habitId, day);
	if (keepAs) {
		const r = withDayCopies(actor, [{ habitId, date: day }], keepAs, run);
		return { ...r.result, before, changed: r.undo !== null, undo: r.undo };
	}
	const was = snapshot(habitId, day);
	const result = run();
	return { ...result, before, changed: !same(was, snapshot(habitId, day)) };
}
