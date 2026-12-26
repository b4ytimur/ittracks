// Many logs in one call. log_many runs log_value or log_done for each entry, so every rule of a
// single log applies; without apply it runs them in a transaction it rolls back (a preview), with
// apply all of them or none, and every day it touches is kept under one undo id for log_restore
// (see day-copies.ts).
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db';
import { snapshot } from '../backfill';
import { ActionError, requireScope, type Actor } from './actor';
import { dayOf, findHabit } from './day';
import { logDone, logValue } from './log';
import { dryRun } from './dry-run';
import { dayKey, same, stateOf, withDayCopies, type DayState } from './day-copies';

const MOST = 200;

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
	/** Why it can't be logged: no such habit, a date that isn't one or is ahead, or two things that don't go together. */
	wrong?: string;
}

/** What an entry asks for that doesn't go together: one of the two would be left out without a word. */
const clash = (e: Entry): string | null =>
	e.dates && e.date ? 'Give date or dates, not both.' : e.value !== undefined && e.level ? 'level is for a day marked done: with a value, the level is the one the value reaches.' : null;

/** Each entry on each of its days, in order, with the habit found and the date read; one that can't be says why. */
function expand(actor: Actor, entries: Entry[]): One[] {
	const out: One[] = [];
	const said = <T,>(read: () => T): T | string => {
		try {
			return read();
		} catch (e) {
			if (e instanceof ActionError) return e.message;
			throw e;
		}
	};
	entries.forEach((entry, i) => {
		const h = said(() => findHabit(actor, entry.habit));
		for (const d of entry.dates ?? [entry.date]) {
			const day = said(() => dayOf(actor, d));
			const wrong = typeof h === 'string' ? h : typeof day === 'string' ? day : clash(entry);
			out.push({ i, entry, habitId: typeof h === 'string' ? '' : h.id, habit: typeof h === 'string' ? entry.habit : h.name, date: typeof day === 'string' ? (d ?? '') : day.date, ...(wrong ? { wrong } : {}) });
		}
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
	const days = ones.filter((o) => !o.wrong).map((o) => ({ habitId: o.habitId, date: o.date }));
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
				if (o.wrong) return { entry: o.i + 1, habit: o.habit, date: o.date, error: o.wrong };
				try {
					return dryRunOne(actor, o);
				} catch (e) {
					if (e instanceof ActionError) return { entry: o.i + 1, habit: o.habit, date: o.date, error: e.message };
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

	const bad = ones.find((o) => o.wrong);
	if (bad) throw new ActionError('invalid', `Entry ${bad.i + 1} (${bad.habit}${bad.date ? `, ${bad.date}` : ''}): ${bad.wrong} Nothing was logged.`);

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
