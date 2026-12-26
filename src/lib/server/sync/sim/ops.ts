// What people and the app do to a device, as data: a test is a list of these, and a failing one shrinks
// to the shortest list that still fails. Each writes as the app does, in one transaction.
import fc from 'fast-check';
import { occurrenceIdOf } from '../../ids';
import { all as allRows, drop, edit, insert as insertRow, nth, put, putBack } from './any-row';
import { ACCOUNT, DATES, type CrashPoint, type Replica } from './replica';
import { change, isIn, isSynced } from './settings';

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
		/** Undo of the last delete here: the habit back under its id, with its days or without. `look`: its days are opened at once. */
		| { k: 'undelete'; days: boolean; look?: boolean }
		/** A form that writes the row back as it was: nothing changed. */
		| { k: 'resave'; h: number }
		| { k: 'log'; h: number; d: number; sets: number[]; note: number | null }
		| { k: 'note'; h: number; d: number; note: number | null }
		/** Clears a day, by emptying it or by taking its row out. */
		| { k: 'clear'; h: number; d: number; how: 'empty' | 'remove' }
		| { k: 'skip'; h: number; d: number }
		/** The Slots a day keeps, which only the newer version has. */
		| { k: 'keep'; h: number; d: number; v: number | null }
		/** The app judges a day, or makes or takes out its row: nobody said anything. */
		| { k: 'judge'; h: number; d: number; how: (typeof JUDGED)[number] }
		/** Today is opened: the day's row is worked out if there is none. */
		| { k: 'look'; h: number; d: number }
		| { k: 'dayNote'; d: number; text: number | null }
		/** One setting changed, and all of them saved. */
		| { k: 'set'; p: number; id: number; v: number | null }
		/** Any table: a new row or all of one, one column, a row deleted, and Undo of that. */
		| { k: 'put'; t: string; n: number; v: number }
		| { k: 'edit'; t: string; n: number; c: number; v: number }
		| { k: 'drop'; t: string; n: number }
		| { k: 'putBack' }
		/** A habit or Task goes to the trash or comes out, and what has been there for its time goes for good. */
		| { k: 'trash'; t: 'habit' | 'task'; n: number; on: boolean }
		| { k: 'sweep' }
		| { k: 'publish' | 'pull' }
		| { k: 'crash'; during: 'publish' | 'pull' | 'snapshot' | 'tidy'; at: CrashPoint }
		/** The database file: copied, an older copy put back, or a second device started from one while the first goes on. */
		| { k: 'backUp' | 'fromBackup' | 'clone' }
		/** A snapshot goes in the folder; a new device starts from one. */
		| { k: 'snapshot' | 'newcomer' }
		/** The device that keeps the store, always the first, removes the old files. */
		| { k: 'tidy' }
		/** The app is updated to the newer version, where it runs the one before. */
		| { k: 'update' }
		| { k: 'deliver'; n: number; how: 'here' | 'evicted' | 'cut' }
		| { k: 'evict'; n: number }
		| { k: 'tick'; ms: number }
		| { k: 'skew'; ms: number }
	);

/** What the app may make of a day by itself, as columns; null takes the row out. */
const JUDGED = [{ status: 'missed' }, { status: 'missed', finished_at: null, level: null }, { status: 'done' }, { status: 'done', finished_at: 5, level: 'minimum' }, { status: 'skipped', finished_at: null }, { extra: 1 }, { extra: 0 }, { picks: '{"slot":"judged"}' }, null] as const;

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
	[4, fc.record({ k: fc.constant('undelete' as const), days: fc.boolean(), look: fc.boolean() })],
	[1, fc.record({ k: fc.constant('resave' as const), h: small })],
	[5, fc.record({ k: fc.constant('log' as const), h: small, d: day, sets: fc.array(small, { maxLength: 3 }), note: maybe(small) })],
	[2, fc.record({ k: fc.constant('note' as const), h: small, d: day, note: maybe(small) })],
	[3, fc.record({ k: fc.constant('clear' as const), h: small, d: day, how: fc.constantFrom('empty' as const, 'remove' as const) })],
	[2, fc.record({ k: fc.constant('look' as const), h: small, d: day })],
	[2, fc.record({ k: fc.constant('skip' as const), h: small, d: day })],
	[8, fc.record({ k: fc.constant('judge' as const), h: small, d: day, how: fc.constantFrom(...JUDGED) })],
	[4, fc.record({ k: fc.constant('dayNote' as const), d: day, text: maybe(small) })],
	[8, fc.record({ k: fc.constant('publish' as const) })],
	[8, fc.record({ k: fc.constant('pull' as const) })],
	[3, fc.record({ k: fc.constant('crash' as const), during: fc.constantFrom('publish' as const, 'pull' as const, 'snapshot' as const), at: fc.oneof(fc.nat({ max: 30 }), fc.constantFrom('before file' as const, 'after file' as const)) })],
	[2, fc.record({ k: fc.constant('backUp' as const) })],
	[1, fc.record({ k: fc.constantFrom('fromBackup' as const, 'clone' as const) })],
	[3, fc.record({ k: fc.constantFrom('snapshot' as const, 'newcomer' as const) })],
	[12, fc.record({ k: fc.constant('deliver' as const), n: fc.nat({ max: 40 }), how: fc.constantFrom('here' as const, 'here' as const, 'here' as const, 'evicted' as const, 'cut' as const) })],
	[1, fc.record({ k: fc.constant('evict' as const), n: small })],
	[3, fc.record({ k: fc.constant('tick' as const), ms: fc.constantFrom(1, 1000, HOUR, 24 * HOUR) })],
	[2, fc.record({ k: fc.constant('skew' as const), ms: fc.constantFrom(0, 60_000, -60_000, HOUR, -HOUR, 24 * HOUR, -24 * HOUR) })]
] as const;

/** Ops on any of these tables. */
const onTables = (tables: string[]) => {
	const t = fc.constantFrom(...tables);
	return [
		[10, fc.record({ k: fc.constant('put' as const), t, n: fc.nat({ max: 2 }), v: small })],
		[12, fc.record({ k: fc.constant('edit' as const), t, n: small, c: fc.nat({ max: 40 }), v: small })],
		[10, fc.record({ k: fc.constant('drop' as const), t, n: small })],
		[8, fc.record({ k: fc.constant('putBack' as const) })]
	] as const;
};
const versions = [
	[2, fc.record({ k: fc.constant('update' as const) })],
	[4, fc.record({ k: fc.constant('keep' as const), h: small, d: day, v: maybe(small) })]
] as const;
/** Few settings at a time, so that edits meet. */
const settings = (places: number[]) => [[14, fc.record({ k: fc.constant('set' as const), p: fc.constantFrom(...places), id: fc.nat({ max: 3 }), v: maybe(small) })]] as const;
const trash = [
	[3, fc.record({ k: fc.constant('trash' as const), t: fc.constantFrom('habit' as const, 'task' as const), n: small, on: fc.boolean() })],
	[2, fc.record({ k: fc.constant('sweep' as const) })]
] as const;

/** `tables` and `places` (settings): the ones this history is about, besides habits, days and day notes. `mixed`: devices run two versions of the app. */
export const anOp = (devices: number, tables: string[], places: number[], mixed = false): fc.Arbitrary<Op> =>
	fc
		.tuple(
			// One more than there are at first: a copy of one, once there is one.
			fc.nat({ max: devices }),
			fc.oneof(...[...kinds, ...trash, ...(tables.length ? onTables(tables) : []), ...(places.length ? settings(places) : []), ...(mixed ? versions : [])].map(([weight, arbitrary]) => ({ weight, arbitrary: arbitrary as fc.Arbitrary<Omit<Op, 'r'>> })))
		)
		.map(([r, op]) => ({ r, ...op }) as Op);

/** What a device keeps outside the database: the last deletes, for their Undo, and how many rows it made. */
export interface Hands {
	dropped?: { table: string; row: Record<string, unknown> };
	deleted: { habit: Record<string, unknown>; days: Record<string, unknown>[]; entries: Record<string, unknown>[] } | null;
	made: number;
}

/**
 * The tables an op may have something to say about. Whatever else it touches, by the database's own rules or
 * by working things out again, isn't news: a device that sent it would undo what others did.
 */
export function speaksOf(op: Op, hands: Hands): string[] {
	switch (op.k) {
		case 'add':
		case 'rename':
		case 'schedule':
		case 'move':
		case 'archive':
			return ['habit'];
		case 'delete':
			return op.within ? ['habit', 'occurrence'] : ['habit'];
		case 'undelete':
			return op.days ? ['habit', 'occurrence'] : ['habit'];
		case 'log':
		case 'note':
		case 'skip':
		case 'keep':
		case 'clear':
			return ['occurrence'];
		case 'dayNote':
			return ['day_note'];
		case 'put':
		case 'edit':
		case 'drop':
		case 'trash':
			return [op.t];
		case 'set':
			return isSynced(op.p) ? ['settings'] : [];
		case 'putBack':
			return hands.dropped ? [hands.dropped.table] : [];
		case 'sweep':
			return ['habit', 'task'];
		default:
			return [];
	}
}

/** An edit on a device. Ops that find nothing to work on do nothing. */
export function act(r: Replica, op: Op, hands: Hands) {
	const s = r.sqlite;
	const run = (sql: string, ...args: unknown[]) => s.prepare(sql).run(...args);
	const all = (sql: string, ...args: unknown[]) => allRows(s, sql, ...args);
	const insert = (_: Replica, table: string, row: Record<string, unknown>) => insertRow(s, table, row);
	const habits = all('SELECT id FROM habit ORDER BY id').map((h) => h.id as string);
	const habit = (n: number) => habits[n % habits.length];
	const now = () => all('SELECT ms FROM sim_clock')[0].ms as number;
	/** The day's row, worked out if there is none. */
	const dayOf = (h: string, d: string) => {
		const id = occurrenceIdOf(h, d);
		// The plan is this device's own guess until something is logged.
		const plan = all('SELECT id FROM variant WHERE habit_id = ? ORDER BY id', h)[r.i];
		run("INSERT INTO occurrence (id, habit_id, date, status, picks, variant_id) VALUES (?, ?, ?, 'due', ?, ?) ON CONFLICT DO NOTHING", id, h, d, JSON.stringify({ slot: `from device ${r.i}` }), plan?.id ?? null);
		return id;
	};
	// A version from before a table or a setting never writes it.
	const { tables } = r.version;
	if (('t' in op && !tables.has(op.t)) || (op.k === 'set' && !isIn(tables.get('settings')!.doc!.rules, op.p))) return;
	s.transaction(() => {
		if (op.k === 'dayNote') {
			const d = DATES[op.d];
			if (op.text === null) run('DELETE FROM day_note WHERE date = ?', d);
			else run('INSERT INTO day_note (account_id, date, text, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at', ACCOUNT, d, `note ${op.text}`, Math.floor(now() / 1000));
			return;
		}
		if (op.k === 'set') return change(s, op.p, op.id, op.v);
		if (op.k === 'put') return put(s, op.t, `${op.t}-${r.i}-${op.n}`, op.v);
		if (op.k === 'edit') return edit(s, op.t, op.n, op.c, op.v);
		if (op.k === 'drop') {
			const row = nth(s, op.t, op.n);
			if (!row) return;
			hands.dropped = { table: op.t, row };
			return drop(s, op.t, row);
		}
		if (op.k === 'putBack') {
			if (hands.dropped && putBack(s, hands.dropped.table, hands.dropped.row)) delete hands.dropped;
			return;
		}
		if (op.k === 'trash') {
			const row = nth(s, op.t, op.n);
			if (row) run(`UPDATE ${op.t} SET archived = ?, delete_after = ? WHERE id = ?`, Number(op.on), op.on ? Math.floor(now() / 1000) + 86_400 : null, row.id);
			return;
		}
		if (op.k === 'sweep') {
			for (const t of ['habit', 'task']) for (const row of all(`SELECT * FROM ${t} WHERE archived = 1 AND delete_after * 1000 < ?`, now())) drop(s, t, row);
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
			if (!putBack(s, 'habit', d.habit)) return;
			if (op.days) {
				const there = (table: string, id: unknown) => all(`SELECT 1 FROM ${table} WHERE id = ?`, id).length > 0;
				for (const o of d.days) insert(r, 'occurrence', { ...o, variant_id: there('variant', o.variant_id) ? o.variant_id : null });
				for (const e of d.entries) if (there('task', e.task_id)) insert(r, 'entry', e);
			}
			if (op.look) for (const date of DATES) dayOf(d.habit.id as string, date);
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
		if (op.k === 'judge')
			r.capture.workedOut(() => {
				const id = occurrenceIdOf(h, DATES[op.d]);
				if (op.how === null) run('DELETE FROM occurrence WHERE id = ?', id);
				else run(`UPDATE occurrence SET ${Object.keys(op.how).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...Object.values(op.how), dayOf(h, DATES[op.d]));
			});
		if (op.k === 'skip') run("UPDATE occurrence SET status = 'skipped', finished_at = NULL, level = NULL WHERE id = ?", dayOf(h, DATES[op.d]));
		if (op.k === 'keep' && tables.get('occurrence')!.cells.has('kept')) run('UPDATE occurrence SET kept = ? WHERE id = ?', op.v === null ? null : `[${op.v}]`, dayOf(h, DATES[op.d]));
		if (op.k === 'note') run('UPDATE occurrence SET notes = ? WHERE id = ?', op.note === null ? null : `felt ${op.note}`, dayOf(h, DATES[op.d]));
		if (op.k === 'log') {
			const id = dayOf(h, DATES[op.d]);
			run("UPDATE occurrence SET status = 'done', finished_at = ?, notes = ?, level = 'target' WHERE id = ?", Math.floor(now() / 1000), op.note === null ? null : `felt ${op.note}`, id);
			// A save replaces the whole day.
			run('DELETE FROM entry WHERE occurrence_id = ?', id);
			const tasks = all('SELECT id FROM task ORDER BY id');
			if (tasks.length) op.sets.forEach((reps, i) => insert(r, 'entry', { id: `e-${r.i}-${hands.made++}`, occurrence_id: id, task_id: tasks[reps % tasks.length].id, values: JSON.stringify({ reps }), sort_order: i, path: 's1' }));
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
