// Many logs in one call, and putting days back as they were. log_many runs log_value or log_done
// for each entry, so every rule of a single log applies; without apply it runs them in a
// transaction it rolls back (a preview), with apply all of them or none. Every day it touches is
// copied before and after (the Day page's own copy, see backfill.ts), under one undo id that
// log_restore takes: it puts back each day still as the call left it, and keeps any day logged since.
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { habit, occurrence, undoSnapshot } from '../db/schema';
import { restore, snapshot, type Snapshot } from '../backfill';
import { progressForIds } from '../progress';
import { getSettings } from '../settings';
import { clockOf } from '../stats';
import { userToday } from '../today';
import { progressText } from '#lib/engine/progress.ts';
import type { Level } from '#lib/engine/streak.ts';
import { ActionError, requireScope, type Actor } from './actor';
import { buildDay, change, dayOf, findHabit } from './day';
import { logDone, logValue } from './log';
import { dryRun } from './dry-run';
import { emit } from './events';

const KEEP_MS = 24 * 3600_000;
const MOST = 200;

// ---------- a day as a person reads it ----------

/** Where a habit's day stands: its status (none: no log), level, progress and the time it was finished. */
export interface DayState {
	status: 'none' | 'due' | 'done' | 'skipped' | 'missed';
	level: Level | null;
	progress: string | null;
	time: string | null;
}

export function stateOf(actor: Actor, habitId: string, date: string): DayState {
	const o = db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();
	if (!o) return { status: 'none', level: null, progress: null, time: null };
	const s = getSettings(actor.accountId);
	const p = o.status === 'skipped' ? undefined : progressForIds([o.id]).get(o.id);
	return {
		status: o.status,
		// A done day without a level of its own was done at Target, as logs and the History page read it.
		level: o.level ?? (o.status === 'done' ? 'target' : null),
		progress: p ? progressText(p) : null,
		time: o.status === 'done' ? clockOf(o.finishedAt, o.date, actor.tz || s.timeZone, s.dayStart) : null
	};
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

const dayKey = (d: Day) => `${d.habitId}@${d.date}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Run a change to these days and keep a copy of each one before and after, under one undo id for
 * log_restore. Null when nothing changed. Call it inside the change's own transaction.
 */
export function withDayCopies<T>(actor: Actor, days: Day[], summary: string, run: () => T): { result: T; undo: string | null } {
	const unique = [...new Map(days.map((d) => [dayKey(d), d])).values()];
	const before = unique.map((d) => snapshot(d.habitId, d.date));
	const result = run();
	const logs = unique.map((d, i) => ({ before: before[i], after: snapshot(d.habitId, d.date) })).filter((k) => !same(k.before, k.after));
	if (!logs.length) return { result, undo: null };
	const id = randomUUID();
	db.delete(undoSnapshot).where(lt(undoSnapshot.createdAt, new Date(Date.now() - KEEP_MS))).run();
	db.insert(undoSnapshot).values({ id, accountId: actor.accountId, data: { logs, summary } satisfies LogBatch }).run();
	return { result, undo: id };
}

/** Put back every day an undo id kept that is still as the change left it; a day logged since stays as it is. */
export function restoreLogs(actor: Actor, id: string) {
	requireScope(actor, 'log');
	const row = db.select().from(undoSnapshot).where(and(eq(undoSnapshot.id, id), eq(undoSnapshot.accountId, actor.accountId))).get();
	const b = row?.data as LogBatch | undefined;
	if (!row || !Array.isArray(b?.logs) || Date.now() - row.createdAt.getTime() > KEEP_MS) throw new ActionError('not_found', 'No logs with that undo id to put back (they are kept for a day).');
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
		db.update(undoSnapshot).set({ data: { ...b, undone: true } }).where(eq(undoSnapshot.id, id)).run();
	});
	return { restored: restored.reverse(), kept };
}

// ---------- log_many ----------

const fieldValue = z.union([z.number(), z.string().max(20000), z.boolean()]);
export const logEntry = z.object({
	habit: z.string().trim().min(1).max(200).describe('Habit id, or its name.'),
	date: z.string().max(20).optional().describe('YYYY-MM-DD, "today" or "yesterday". Default: today.'),
	dates: z.array(z.string().max(20)).min(1).max(100).optional().describe('Or the same entry on each of these days.'),
	value: fieldValue.optional().describe('Log this value, as log_value does. Left out: mark the day done, as log_done does.'),
	field: z.string().max(200).optional().describe('With value: the field (id or name). Default: the habit\'s one number with a target.'),
	task: z.string().max(200).optional().describe('With value: the Task, when the habit has several.'),
	mode: z.enum(['add', 'set']).optional().describe('With value: add to a number logged that day, or set it. Default: the field\'s sameDay.'),
	how: z.enum(['auto', 'targets', 'same', 'mark']).optional().describe('Without value: as log_done\'s how.'),
	level: z.enum(['minimum', 'target', 'stretch']).optional().describe('Without value: the level reached.'),
	finish: z.enum(['auto', 'yes', 'no']).optional(),
	extra: z.boolean().optional().describe('Log even on a day it is not due.')
});
export const logManyInput = z.object({
	entries: z.array(logEntry).min(1).max(100),
	apply: z.boolean().optional().describe('Leave out to preview.'),
	check: z.string().max(80).optional().describe("With apply: the preview's check.")
});
type Entry = z.infer<typeof logEntry>;

interface One {
	i: number;
	entry: Entry;
	habitId: string;
	habit: string;
	date: string;
}

/** Each entry on each of its days, in order, with the habit found and the date read. */
function expand(actor: Actor, entries: Entry[]): One[] {
	const out: One[] = [];
	entries.forEach((entry, i) => {
		const h = findHabit(actor, entry.habit);
		for (const d of entry.dates ?? [entry.date]) out.push({ i, entry, habitId: h.id, habit: h.name, date: dayOf(actor, d).date });
	});
	if (out.length > MOST) throw new ActionError('invalid', `That is ${out.length} logs; one call takes at most ${MOST}.`);
	return out;
}

function runOne(actor: Actor, o: One) {
	const before = stateOf(actor, o.habitId, o.date);
	const e = o.entry;
	if (e.value !== undefined) {
		const r = logValue(actor, { habit: o.habitId, date: o.date, value: e.value, field: e.field, task: e.task, mode: e.mode, finish: e.finish, extra: e.extra });
		return { habit: o.habit, date: o.date, did: 'value' as const, field: r.field, value: r.value, previous: r.previous, unit: r.unit || undefined, before, after: stateOf(actor, o.habitId, o.date) };
	}
	const r = logDone(actor, { habit: o.habitId, date: o.date, how: e.how, level: e.level, extra: e.extra });
	return { habit: o.habit, date: o.date, did: 'done' as const, before, after: stateOf(actor, o.habitId, o.date), ...(r.missing?.length ? { missing: r.missing } : {}), ...(r.left?.length ? { left: r.left } : {}) };
}

const where = (o: One) => `Entry ${o.i + 1} (${o.habit}, ${o.date})`;

/** Preview many logs, or save them all with `apply: true`. */
export function logMany(actor: Actor, input: z.infer<typeof logManyInput>) {
	requireScope(actor, 'log');
	const ones = expand(actor, input.entries);
	const days = ones.map((o) => ({ habitId: o.habitId, date: o.date }));
	const check = createHash('sha256')
		.update(JSON.stringify([actor.accountId, input.entries, [...new Set(days.map(dayKey))].map((k) => snapshot(k.split('@')[0], k.split('@')[1]))]))
		.digest('base64url')
		.slice(0, 16);
	const changed = (rows: { before: DayState; after: DayState; value?: unknown; previous?: unknown }[]) =>
		rows.filter((r) => !same(r.before, r.after) || ('value' in r && !same(r.value, r.previous))).length;

	if (!input.apply) {
		// Each entry on its own, so one that can't be logged says why and the others still show.
		const rows = dryRun(() =>
			ones.map((o) => {
				try {
					return dryRunOne(actor, o);
				} catch (e) {
					if (e instanceof ActionError) return { habit: o.habit, date: o.date, error: e.message };
					throw e;
				}
			})
		);
		const failed = rows.filter((r) => 'error' in r).length;
		return {
			preview: true,
			check,
			logs: rows,
			summary: `${ones.length} log${ones.length === 1 ? '' : 's'}: ${changed(rows.filter((r): r is Exclude<typeof r, { error: string }> => !('error' in r)))} would change${failed ? `, ${failed} can't be logged (see error)` : ''}.`,
			next: failed
				? 'Fix or leave out the entries with an error, then preview again: applying logs all of them or none.'
				: 'Nothing is saved yet. Show the user what changes and ask. To save, call log_many again with the same entries, apply: true and this check.'
		};
	}

	return db.transaction(() => {
		if (input.check && input.check !== check) throw new ActionError('conflict', 'Something changed since the preview (or the entries are not the same). Preview again.');
		const summary = `log_many: ${ones.length} log${ones.length === 1 ? '' : 's'}`;
		const { result: rows, undo } = withDayCopies(actor, days, summary, () =>
			ones.map((o) => {
				try {
					return runOne(actor, o);
				} catch (e) {
					if (e instanceof ActionError) throw new ActionError(e.code, `${where(o)}: ${e.message}`, e.details);
					throw e;
				}
			})
		);
		return {
			preview: false,
			undo,
			logs: rows,
			summary: `${changed(rows)} of ${ones.length} log${ones.length === 1 ? '' : 's'} changed.`,
			next: undo ? 'Saved. log_restore with this undo id puts every day back as it was (for a day).' : 'Nothing changed.'
		};
	});
}

/** One entry inside the preview: its own savepoint, so a failed one leaves nothing half done for the next. */
function dryRunOne(actor: Actor, o: One) {
	return db.transaction(() => runOne(actor, o));
}
