// What people and the app do to a device, as data: a test is a list of these, and a failing one shrinks
// to the shortest list that still fails. Each writes as the app does, in one transaction.
import fc from 'fast-check';
import { occurrenceIdOf } from '../../ids';
import { ACCOUNT, DATES, TASKS, type CrashPoint, type Replica } from './replica';

type At = { r: number };
export type Op = At &
	(
		| { k: 'add'; name: number; inside: number | null }
		| { k: 'rename'; h: number; name: number }
		| { k: 'schedule'; h: number; every: number }
		| { k: 'move'; h: number; into: number | null }
		| { k: 'archive'; h: number; on: boolean }
		/** Deletes a habit with its days. `within`: something about it changes first, before anything is sent. */
		| { k: 'delete'; h: number; within: boolean }
		/** Undo of the last delete here: the habit back under its id, with its days or without. */
		| { k: 'undelete'; days: boolean }
		/** A form that writes the row back as it was: nothing changed. */
		| { k: 'resave'; h: number }
		| { k: 'log'; h: number; d: number; sets: number[]; note: number | null }
		| { k: 'note'; h: number; d: number; note: number | null }
		/** Clears a day, by emptying it or by taking its row out. */
		| { k: 'clear'; h: number; d: number; how: 'empty' | 'remove' }
		/** Today is opened: the day's row is worked out if there is none. */
		| { k: 'look'; h: number; d: number }
		| { k: 'dayNote'; d: number; text: number | null }
		| { k: 'publish' | 'pull' }
		| { k: 'crash'; during: 'publish' | 'pull'; at: CrashPoint }
		| { k: 'deliver'; n: number; how: 'here' | 'evicted' | 'cut' }
		| { k: 'evict'; n: number }
		| { k: 'tick'; ms: number }
		| { k: 'skew'; ms: number }
	);

const small = fc.nat({ max: 9 });
const day = fc.nat({ max: DATES.length - 1 });
const maybe = <T>(a: fc.Arbitrary<T>) => fc.option(a, { nil: null });
const HOUR = 3_600_000;
const kinds = [
	[2, fc.record({ k: fc.constant('add' as const), name: small, inside: maybe(small) })],
	[4, fc.record({ k: fc.constant('rename' as const), h: small, name: small })],
	[2, fc.record({ k: fc.constant('schedule' as const), h: small, every: small })],
	[3, fc.record({ k: fc.constant('move' as const), h: small, into: maybe(small) })],
	[1, fc.record({ k: fc.constant('archive' as const), h: small, on: fc.boolean() })],
	[4, fc.record({ k: fc.constant('delete' as const), h: small, within: fc.boolean() })],
	[4, fc.record({ k: fc.constant('undelete' as const), days: fc.boolean() })],
	[1, fc.record({ k: fc.constant('resave' as const), h: small })],
	[5, fc.record({ k: fc.constant('log' as const), h: small, d: day, sets: fc.array(small, { maxLength: 3 }), note: maybe(small) })],
	[2, fc.record({ k: fc.constant('note' as const), h: small, d: day, note: maybe(small) })],
	[3, fc.record({ k: fc.constant('clear' as const), h: small, d: day, how: fc.constantFrom('empty' as const, 'remove' as const) })],
	[2, fc.record({ k: fc.constant('look' as const), h: small, d: day })],
	[4, fc.record({ k: fc.constant('dayNote' as const), d: day, text: maybe(small) })],
	[8, fc.record({ k: fc.constant('publish' as const) })],
	[8, fc.record({ k: fc.constant('pull' as const) })],
	[3, fc.record({ k: fc.constant('crash' as const), during: fc.constantFrom('publish' as const, 'pull' as const), at: fc.oneof(fc.nat({ max: 30 }), fc.constantFrom('before file' as const, 'after file' as const)) })],
	[12, fc.record({ k: fc.constant('deliver' as const), n: fc.nat({ max: 40 }), how: fc.constantFrom('here' as const, 'here' as const, 'here' as const, 'evicted' as const, 'cut' as const) })],
	[1, fc.record({ k: fc.constant('evict' as const), n: small })],
	[3, fc.record({ k: fc.constant('tick' as const), ms: fc.constantFrom(1, 1000, HOUR, 24 * HOUR) })],
	[2, fc.record({ k: fc.constant('skew' as const), ms: fc.constantFrom(0, 60_000, -60_000, HOUR, -HOUR, 24 * HOUR, -24 * HOUR) })]
] as const;

export const anOp = (devices: number): fc.Arbitrary<Op> =>
	fc.tuple(fc.nat({ max: devices - 1 }), fc.oneof(...kinds.map(([weight, arbitrary]) => ({ weight, arbitrary: arbitrary as fc.Arbitrary<Omit<Op, 'r'>> })))).map(([r, op]) => ({ r, ...op }) as Op);

/** What a device keeps outside the database: the last delete, for its Undo, and how many rows it made. */
export interface Hands {
	deleted: { habit: Record<string, unknown>; days: Record<string, unknown>[]; entries: Record<string, unknown>[] } | null;
	made: number;
}

const insert = (r: Replica, table: string, row: Record<string, unknown>) =>
	r.sqlite.prepare(`INSERT INTO "${table}" (${Object.keys(row).map((c) => `"${c}"`).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row));

/** An edit on a device. Ops that find nothing to work on do nothing. */
export function act(r: Replica, op: Op, hands: Hands) {
	const s = r.sqlite;
	const run = (sql: string, ...args: unknown[]) => s.prepare(sql).run(...args);
	const all = (sql: string, ...args: unknown[]) => s.prepare(sql).all(...args) as Record<string, unknown>[];
	const habits = all('SELECT id FROM habit ORDER BY id').map((h) => h.id as string);
	const habit = (n: number) => habits[n % habits.length];
	const now = () => all('SELECT ms FROM sim_clock')[0].ms as number;
	/** The day's row, worked out if there is none. */
	const dayOf = (h: string, d: string) => {
		const id = occurrenceIdOf(h, d);
		// The plan is this device's own guess until something is logged.
		run("INSERT INTO occurrence (id, habit_id, date, status, picks) VALUES (?, ?, ?, 'due', ?) ON CONFLICT DO NOTHING", id, h, d, JSON.stringify({ slot: `from device ${r.i}` }));
		return id;
	};
	s.transaction(() => {
		if (op.k === 'dayNote') {
			const d = DATES[op.d];
			if (op.text === null) run('DELETE FROM day_note WHERE date = ?', d);
			else run('INSERT INTO day_note (account_id, date, text, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at', ACCOUNT, d, `note ${op.text}`, Math.floor(now() / 1000));
			return;
		}
		if (op.k === 'add') {
			const id = `made-${r.i}-${hands.made++}`;
			insert(r, 'habit', { id, account_id: ACCOUNT, name: `habit ${op.name}`, direction: 'build', start_date: '2026-11-01', created_at: Math.floor(now() / 1000), parent_id: op.inside === null || !habits.length ? null : habit(op.inside) });
			return;
		}
		if (op.k === 'undelete') {
			const d = hands.deleted;
			if (!d || habits.includes(d.habit.id as string)) return;
			insert(r, 'habit', { ...d.habit, parent_id: habits.includes(d.habit.parent_id as string) ? d.habit.parent_id : null });
			if (op.days) {
				for (const o of d.days) insert(r, 'occurrence', o);
				for (const e of d.entries) insert(r, 'entry', e);
			}
			hands.deleted = null;
			return;
		}
		if (!habits.length || !('h' in op)) return;
		const h = habit(op.h);
		if (op.k === 'rename') run('UPDATE habit SET name = ? WHERE id = ?', `name ${op.name}`, h);
		if (op.k === 'archive') run('UPDATE habit SET archived = ? WHERE id = ?', Number(op.on), h);
		if (op.k === 'schedule') run('UPDATE habit SET earlier_schedules = json_array(schedule), schedule = ? WHERE id = ?', JSON.stringify({ kind: 'interval', every: op.every + 1 }), h);
		if (op.k === 'move') run('UPDATE habit SET parent_id = ?, earlier_parents = json_array(parent_id) WHERE id = ?', op.into === null ? null : habit(op.into), h);
		if (op.k === 'resave') {
			const [row] = all('SELECT * FROM habit WHERE id = ?', h);
			run(`UPDATE habit SET ${Object.keys(row).map((c) => `"${c}" = ?`).join(', ')} WHERE id = ?`, ...Object.values(row), h);
			const id = occurrenceIdOf(h, DATES[0]);
			const entries = all('SELECT * FROM entry WHERE occurrence_id = ?', id);
			run('DELETE FROM entry WHERE occurrence_id = ?', id);
			entries.forEach((e, i) => insert(r, 'entry', { ...e, id: `${e.id}-${i}` }));
		}
		if (op.k === 'delete') {
			if (op.within) {
				run('UPDATE habit SET name = ? WHERE id = ?', 'just before', h);
				run('UPDATE occurrence SET notes = ? WHERE habit_id = ?', 'just before', h);
			}
			hands.deleted = {
				habit: all('SELECT * FROM habit WHERE id = ?', h)[0],
				days: all('SELECT * FROM occurrence WHERE habit_id = ?', h),
				entries: all('SELECT * FROM entry WHERE occurrence_id IN (SELECT id FROM occurrence WHERE habit_id = ?)', h)
			};
			run('DELETE FROM habit WHERE id = ?', h);
		}
		if (op.k === 'look') dayOf(h, DATES[op.d]);
		if (op.k === 'note') run('UPDATE occurrence SET notes = ? WHERE id = ?', op.note === null ? null : `felt ${op.note}`, dayOf(h, DATES[op.d]));
		if (op.k === 'log') {
			const id = dayOf(h, DATES[op.d]);
			run("UPDATE occurrence SET status = 'done', finished_at = ?, notes = ?, level = 'target' WHERE id = ?", Math.floor(now() / 1000), op.note === null ? null : `felt ${op.note}`, id);
			// A save replaces the whole day.
			run('DELETE FROM entry WHERE occurrence_id = ?', id);
			op.sets.forEach((reps, i) => insert(r, 'entry', { id: `e-${r.i}-${hands.made++}`, occurrence_id: id, task_id: TASKS[reps % 2], values: JSON.stringify({ reps }), sort_order: i, path: 's1' }));
		}
		if (op.k === 'clear') {
			const id = occurrenceIdOf(h, DATES[op.d]);
			if (op.how === 'remove') run('DELETE FROM occurrence WHERE id = ?', id);
			else {
				run("UPDATE occurrence SET status = 'due', finished_at = NULL, notes = NULL, level = NULL WHERE id = ?", id);
				run('DELETE FROM entry WHERE occurrence_id = ?', id);
			}
		}
	})();
}
