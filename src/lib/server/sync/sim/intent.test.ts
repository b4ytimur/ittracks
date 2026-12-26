// What people expect when two devices were used at the same time. Convergence says every device agrees;
// these say on what.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TUNING } from '#lib/sync/types.ts';
import { occurrenceIdOf } from '../../ids';
import { drop, find, putBack } from './any-row';
import { openGroup } from './group';
import { problems, registers, restate } from './look';
import { act, type Hands, type Op } from './ops';
import { ACCOUNT, DATES, HABITS, TASKS, type Replica } from './replica';
import { readSettings } from './settings';

type Edit = Op extends infer O ? (O extends Op ? Omit<O, 'r'> : never) : never;
let group: ReturnType<typeof openGroup>;
let a: Replica;
let b: Replica;
const hands = new Map<Replica, Hands>();
const on = (r: Replica, ...edits: Edit[]) => {
	for (const e of edits) {
		// Each edit a second after the last: which one is later is what these are about.
		group.tick(1000);
		act(r, { r: r.i, ...e } as Op, hands.get(r)!);
	}
};
const one = (r: Replica, sql: string, ...args: unknown[]) => r.sqlite.prepare(sql).get(...args) as Record<string, unknown> | undefined;
const habit = (r: Replica, id: string) => one(r, 'SELECT name, schedule, parent_id FROM habit WHERE id = ?', id);
const dayOf = (r: Replica, h: string, d: string) => one(r, 'SELECT finished_at, notes, status FROM occurrence WHERE id = ?', occurrenceIdOf(h, d));
const setsOf = (r: Replica, h: string, d: string) =>
	(r.sqlite.prepare(`SELECT json_extract("values", '$.reps') AS reps FROM entry WHERE occurrence_id = ? ORDER BY sort_order`).all(occurrenceIdOf(h, d)) as { reps: number }[]).map((x) => x.reps);
/** A save of the app's, a second after the last. */
function save<T>(r: Replica, write: () => T): T {
	group.tick(1000);
	return r.sqlite.transaction(write)();
}
const sql = (r: Replica, text: string, ...args: unknown[]) => save(r, () => r.sqlite.prepare(text).run(...args));
/** Deletes a row as the app does, and returns what its Undo puts back. */
const remove = (r: Replica, table: string, id: string) => {
	const row = find(r.sqlite, table, { id, account_id: ACCOUNT });
	save(r, () => drop(r.sqlite, table, row));
	return () => expect(save(r, () => putBack(r.sqlite, table, row))).toBe(true);
};
/** Both devices hear everything, and agree. */
async function meet() {
	while (await group.round());
	expect(registers(b)).toEqual(registers(a));
	expect([...problems(a), ...problems(b)]).toEqual([]);
}

beforeEach(() => {
	group = openGroup(2);
	[a, b] = group.devices;
	for (const r of group.devices) hands.set(r, { deleted: null, made: 0 });
});
afterEach(() => group.close());

describe('two devices edit one habit', () => {
	it('keeps a new name from one and a new schedule from the other', async () => {
		on(a, { k: 'rename', h: 0, name: 1 });
		on(b, { k: 'schedule', h: 0, every: 2 });
		await meet();
		expect(habit(a, HABITS[0])).toMatchObject({ name: 'name 1', schedule: '{"kind":"interval","every":3}' });
	});
	it('takes the later of two names, whoever sends first', async () => {
		on(a, { k: 'rename', h: 0, name: 1 });
		on(b, { k: 'rename', h: 0, name: 2 });
		await b.engine.publish();
		await meet();
		expect(habit(a, HABITS[0])!.name).toBe('name 2');
	});
});

describe('two devices log one day', () => {
	it('keeps the later log, with its own sets', async () => {
		on(a, { k: 'log', h: 0, d: 1, sets: [1, 2, 3], note: null });
		on(b, { k: 'log', h: 0, d: 1, sets: [7], note: null });
		await meet();
		expect(setsOf(a, HABITS[0], DATES[1])).toEqual([7]);
	});
	it('keeps sets from one and a note from the other', async () => {
		on(a, { k: 'log', h: 0, d: 1, sets: [1, 2], note: null });
		on(b, { k: 'note', h: 0, d: 1, note: 4 });
		await meet();
		expect(setsOf(b, HABITS[0], DATES[1])).toEqual([1, 2]);
		expect(dayOf(a, HABITS[0], DATES[1])!.notes).toBe('felt 4');
	});
	it('clears a day that was taken out, and one that was emptied', async () => {
		on(a, { k: 'clear', h: 0, d: 0, how: 'remove' });
		await meet();
		expect(dayOf(b, HABITS[0], DATES[0])?.finished_at ?? null).toBe(null);
		expect(setsOf(b, HABITS[0], DATES[0])).toEqual([]);
		on(b, { k: 'log', h: 0, d: 0, sets: [5], note: null });
		await meet();
		on(b, { k: 'clear', h: 0, d: 0, how: 'empty' });
		await meet();
		expect(dayOf(a, HABITS[0], DATES[0])?.finished_at ?? null).toBe(null);
	});
});

describe('the app judges a day', () => {
	const [h, d] = [1, 1];
	const day = (r: Replica) => dayOf(r, HABITS[h], DATES[d]);
	const short = { status: 'missed', finished_at: null, level: null } as const;

	it('and sends none of it', async () => {
		on(a, { k: 'judge', h, d, how: { status: 'done', finished_at: 5, level: 'minimum' } }, { k: 'judge', h, d: 0, how: null });
		on(a, { k: 'judge', h: 0, d: 0, how: short }, { k: 'judge', h: 0, d: 0, how: { extra: 1 } });
		expect(await a.engine.publish()).toBe(0);
		expect(problems(a)).toEqual([]);
	});
	it('and still knows what a person said about it', async () => {
		on(a, { k: 'log', h, d, sets: [3], note: null });
		on(a, { k: 'judge', h, d, how: short });
		await meet();
		expect(day(a)!.status).toBe('missed');
		expect(day(b)).toMatchObject({ status: 'done', finished_at: expect.any(Number) });
		restate(a);
		expect(day(a)).toEqual(day(b));
	});
	it('missed, and a person who opens it again says that it is not done', async () => {
		on(a, { k: 'log', h, d, sets: [3], note: null });
		on(a, { k: 'judge', h, d, how: { status: 'missed' } });
		await meet();
		on(a, { k: 'clear', h, d, how: 'empty' });
		await meet();
		for (const r of [a, b]) expect(day(r)).toMatchObject({ status: 'due', finished_at: null });
	});
	it('away, and has its note back when someone logs it', async () => {
		on(a, { k: 'note', h, d, note: 1 }, { k: 'judge', h, d, how: null });
		await meet();
		expect([day(a), day(b)!.notes]).toEqual([undefined, 'felt 1']);
		on(b, { k: 'skip', h, d });
		await meet();
		expect(day(a)).toMatchObject({ status: 'skipped', notes: 'felt 1' });
	});
	it('and a skip on one device ends a Done on the other, when it came later', async () => {
		on(a, { k: 'log', h, d, sets: [], note: null });
		on(b, { k: 'skip', h, d });
		await meet();
		for (const r of [a, b]) expect(day(r)).toMatchObject({ status: 'skipped', finished_at: null });
	});
});

describe('one device deletes a habit', () => {
	it('stays deleted though the other changed it later', async () => {
		on(a, { k: 'delete', h: 1, within: false });
		on(b, { k: 'rename', h: 1, name: 3 }, { k: 'log', h: 1, d: 1, sets: [2], note: 1 });
		await meet();
		expect(habit(b, HABITS[1])).toBeUndefined();
		expect(dayOf(b, HABITS[1], DATES[1])).toBeUndefined();
	});
	it('comes back by Undo with what the other did meanwhile', async () => {
		on(a, { k: 'delete', h: 1, within: false });
		on(b, { k: 'log', h: 1, d: 1, sets: [2], note: 1 });
		await meet();
		on(a, { k: 'undelete', days: true });
		await meet();
		for (const r of [a, b]) {
			expect(habit(r, HABITS[1])).toBeDefined();
			expect(setsOf(r, HABITS[1], DATES[1])).toEqual([2]);
		}
	});
	it('lets go of the habits inside it, and takes them back by Undo', async () => {
		on(a, { k: 'delete', h: 0, within: false });
		await meet();
		for (const r of [a, b]) expect(habit(r, HABITS[2])!.parent_id).toBe(null);
		on(a, { k: 'undelete', days: true });
		await meet();
		for (const r of [a, b]) {
			expect(habit(r, HABITS[2])!.parent_id).toBe(HABITS[0]);
			// Its days went and came with it. Nobody cleared them.
			expect(setsOf(r, HABITS[0], DATES[0])).toEqual([5]);
		}
	});
	it('has its days come back with it, even when only the habit was put back', async () => {
		on(a, { k: 'delete', h: 0, within: false });
		await meet();
		on(a, { k: 'undelete', days: false });
		await meet();
		for (const r of [a, b]) {
			expect(setsOf(r, HABITS[0], DATES[0])).toEqual([5]);
			expect(dayOf(r, HABITS[0], DATES[0])!.notes).toBe('from before');
		}
	});
	it('leaves a habit where the other moved it meanwhile', async () => {
		on(a, { k: 'delete', h: 0, within: false });
		on(b, { k: 'move', h: 2, into: 1 });
		await meet();
		on(a, { k: 'undelete', days: true });
		await meet();
		expect(habit(a, HABITS[2])!.parent_id).toBe(HABITS[1]);
	});
});

describe('one device deletes a Task', () => {
	/** The Tasks of a day's sets. */
	const did = (r: Replica) => r.sqlite.prepare('SELECT task_id AS t FROM entry WHERE occurrence_id = ? ORDER BY sort_order').all(occurrenceIdOf(HABITS[1], DATES[1])).map((e) => (e as { t: string }).t);
	const task = (r: Replica, id: string) => one(r, 'SELECT name, parent_task_id, archived FROM task WHERE id = ?', id);
	const logs = (r: Replica, ...tasks: string[]) => {
		on(r, { k: 'log', h: 1, d: 1, sets: [], note: 1 });
		save(r, () => tasks.forEach((t, i) => r.sqlite.prepare('INSERT INTO entry (id, occurrence_id, task_id, "values", sort_order) VALUES (?, ?, ?, ?, ?)').run(`${r.i} set ${i}`, occurrenceIdOf(HABITS[1], DATES[1]), t, `{"reps":${i}}`, i)));
	};
	beforeEach(async () => {
		sql(a, "INSERT INTO task (id, account_id, name, created_at, parent_task_id) VALUES ('step', ?, 'Warm-up', 1, ?)", ACCOUNT, TASKS[0]);
		await meet();
	});

	it('takes its steps and its sets along, and leaves the other sets of the day', async () => {
		logs(b, TASKS[0], TASKS[1], 'step');
		remove(a, 'task', TASKS[0]);
		await meet();
		for (const r of [a, b]) {
			expect(task(r, 'step')).toBeUndefined();
			expect(did(r)).toEqual([TASKS[1]]);
			expect(dayOf(r, HABITS[1], DATES[1])).toMatchObject({ notes: 'felt 1' });
		}
	});
	it('has all of it back by Undo, with what the other changed meanwhile', async () => {
		logs(b, TASKS[0], TASKS[1], 'step');
		await meet();
		const undo = remove(a, 'task', TASKS[0]);
		sql(b, "UPDATE task SET name = 'Stretch' WHERE id = 'step'");
		sql(b, "UPDATE task SET name = 'Squat' WHERE id = ?", TASKS[0]);
		await meet();
		expect(did(b)).toEqual([TASKS[1]]);
		undo();
		await meet();
		for (const r of [a, b]) {
			expect(task(r, TASKS[0])).toMatchObject({ name: 'Squat' });
			expect(task(r, 'step')).toMatchObject({ name: 'Stretch', parent_task_id: TASKS[0] });
			expect(did(r)).toEqual([TASKS[0], TASKS[1], 'step']);
		}
	});
	it('has its sets back in a day that was changed since, but not in one that was cleared', async () => {
		for (const [edit, sets] of [
			[() => sql(b, `UPDATE entry SET "values" = '{"reps":9}' WHERE occurrence_id = ? AND task_id = ?`, occurrenceIdOf(HABITS[1], DATES[1]), TASKS[1]), [TASKS[0], TASKS[1]]],
			[() => on(b, { k: 'clear', h: 1, d: 1, how: 'empty' }), []]
		] as const) {
			logs(a, TASKS[0], TASKS[1]);
			await meet();
			const undo = remove(a, 'task', TASKS[0]);
			await meet();
			edit();
			await meet();
			undo();
			await meet();
			expect(did(a)).toEqual(sets);
			expect(did(b)).toEqual(sets);
		}
	});
	it('leaves a step the other device logged in archived, not deleted', async () => {
		remove(a, 'task', 'step');
		logs(b, 'step');
		await meet();
		for (const r of [a, b]) {
			expect(task(r, 'step')).toMatchObject({ archived: 1 });
			expect(did(r)).toEqual(['step']);
		}
	});
});

describe('the trash', () => {
	const DAY = 24 * 3_600_000;
	const trash = (r: Replica, on: boolean) => sql(r, 'UPDATE habit SET archived = ?, delete_after = ? WHERE id = ?', Number(on), on ? Math.floor((r.sqlite.prepare('SELECT ms FROM sim_clock').pluck().get() as number) / 1000) + 86_400 : null, HABITS[1]);
	const sweep = (r: Replica) => on(r, { k: 'sweep' });

	it('empties everywhere when its time is up', async () => {
		trash(a, true);
		await meet();
		expect(habit(b, HABITS[1])).toBeDefined();
		group.tick(DAY);
		sweep(a);
		await meet();
		for (const r of [a, b]) expect(habit(r, HABITS[1])).toBeUndefined();
	});
	it('gives a habit back that one device took out in time and the other let go', async () => {
		trash(a, true);
		await meet();
		trash(b, false);
		on(b, { k: 'log', h: 1, d: 1, sets: [4], note: null });
		group.tick(DAY);
		sweep(a);
		expect(habit(a, HABITS[1])).toBeUndefined();
		await meet();
		for (const r of [a, b]) {
			expect(habit(r, HABITS[1])).toBeDefined();
			expect(setsOf(r, HABITS[1], DATES[1])).toEqual([4]);
		}
		// And it stays: the time that was up is over.
		group.tick(DAY);
		for (const r of [a, b]) sweep(r);
		await meet();
		expect(habit(a, HABITS[1])).toBeDefined();
	});
	it('has a habit that a backup brings back after its time was up on both, until either lets it go again', async () => {
		trash(a, true);
		await meet();
		group.tick(DAY);
		const undo = remove(a, 'habit', HABITS[1]);
		await meet();
		undo();
		await meet();
		for (const r of [a, b]) expect(habit(r, HABITS[1])).toBeDefined();
		sweep(b);
		await meet();
		for (const r of [a, b]) expect(habit(r, HABITS[1])).toBeUndefined();
	});
});

describe('something taken out of a form', () => {
	const archived = (r: Replica, table: string, id: string) => one(r, `SELECT archived FROM ${table} WHERE id = ?`, id)?.archived;
	beforeEach(async () => {
		sql(a, "INSERT INTO variant (id, habit_id, name) VALUES ('v', ?, 'Short')", HABITS[1]);
		sql(a, "INSERT INTO metric (id, task_id, name, type) VALUES ('m', ?, 'Reps', 'number')", TASKS[0]);
		await meet();
	});
	it('is archived, because the other device may have logged with it', async () => {
		sql(a, "DELETE FROM variant WHERE id = 'v'");
		sql(a, "DELETE FROM metric WHERE id = 'm'");
		on(b, { k: 'note', h: 1, d: 1, note: 1 });
		sql(b, "UPDATE occurrence SET variant_id = 'v', finished_at = 1 WHERE id = ?", occurrenceIdOf(HABITS[1], DATES[1]));
		await meet();
		for (const r of [a, b]) {
			expect([archived(r, 'variant', 'v'), archived(r, 'metric', 'm')]).toEqual([1, 1]);
			expect(one(r, 'SELECT variant_id FROM occurrence WHERE id = ?', occurrenceIdOf(HABITS[1], DATES[1]))).toEqual({ variant_id: 'v' });
		}
	});
	it('is gone when nobody else ever had it', () => {
		sql(a, "INSERT INTO variant (id, habit_id, name) VALUES ('new', ?, 'Long')", HABITS[1]);
		sql(a, "DELETE FROM variant WHERE id = 'new'");
		expect(archived(a, 'variant', 'new')).toBeUndefined();
	});
	it('goes with the habit or Task it is part of', async () => {
		remove(a, 'habit', HABITS[1]);
		remove(a, 'task', TASKS[0]);
		await meet();
		for (const r of [a, b]) expect([archived(r, 'variant', 'v'), archived(r, 'metric', 'm')]).toEqual([undefined, undefined]);
	});
});

describe('what every device makes by itself from a row', () => {
	const [FROM, OTHER] = HABITS;
	/** As the app does once something is due: written here now, and there whenever that device is next opened. */
	const carry = (r: Replica, write: () => unknown) => {
		group.tick(1000);
		r.capture.carried([{ table: 'habit', key: [FROM] }], write);
	};
	const name = (r: Replica, to: string, id = FROM) => r.sqlite.prepare('UPDATE habit SET name = ? WHERE id = ?').run(to, id);
	/** Another habit made from that one. */
	const make = (r: Replica, called = 'next') => putBack(r.sqlite, 'habit', { ...find(r.sqlite, 'habit', { id: FROM, account_id: ACCOUNT }), id: 'next', name: called });

	it('reaches the others, and goes by a person who wrote over it', async () => {
		carry(a, () => name(a, 'carried'));
		await meet();
		expect(habit(b, FROM)!.name).toBe('carried');
		on(b, { k: 'rename', h: 0, name: 1 });
		await meet();
		expect(habit(a, FROM)!.name).toBe('name 1');
	});
	it('goes over what was known, whoever said it', async () => {
		on(a, { k: 'rename', h: 0, name: 1 }, { k: 'rename', h: 1, name: 1 });
		await meet();
		for (const [i, r] of [a, b, a].entries()) {
			const to = `carried, ${i}`;
			carry(r, () => (name(r, to), name(r, to, OTHER)));
			await meet();
			for (const x of [a, b]) expect([habit(x, FROM)!.name, habit(x, OTHER)!.name]).toEqual([to, to]);
		}
	});
	it('gives way to what a person did before it, where that was not known yet', async () => {
		on(b, { k: 'rename', h: 0, name: 1 });
		carry(a, () => (name(a, 'carried'), make(a)));
		await meet();
		expect(habit(a, FROM)!.name).toBe('name 1');
		on(b, { k: 'schedule', h: 0, every: 2 });
		sql(b, "UPDATE habit SET name = 'mine' WHERE id = 'next'");
		sql(a, "DELETE FROM habit WHERE id = 'next'");
		carry(b, () => name(b, 'carried'));
		await meet();
		expect([habit(a, FROM)!.name, habit(a, 'next')]).toEqual(['carried', undefined]);
	});
	it.each([[0, 1], [1, 0]])('is taken from the device that knew more, whichever did it last (%i)', async (more, less) => {
		const [knows, other] = [group.devices[more], group.devices[less]];
		on(knows, { k: 'rename', h: 0, name: 1 });
		await knows.engine.publish();
		carry(knows, () => make(knows, 'from name 1'));
		carry(other, () => make(other, 'from the old name'));
		await meet();
		for (const r of [a, b]) expect(habit(r, 'next')!.name).toBe('from name 1');
	});
	it('counts a change that it wrote over before anyone heard of it', async () => {
		on(b, { k: 'rename', h: 1, name: 2 });
		on(a, { k: 'rename', h: 1, name: 1 });
		carry(a, () => name(a, 'carried', OTHER));
		await meet();
		expect(habit(b, OTHER)!.name).toBe('carried');
		// Such a change is one the next goes after, also on a clock that was set back since.
		on(a, { k: 'rename', h: 1, name: 1 });
		carry(a, () => name(a, 'again', OTHER));
		await a.engine.publish();
		group.tick(-60_000);
		on(a, { k: 'rename', h: 1, name: 3 });
		await meet();
		expect(habit(b, OTHER)!.name).toBe('name 3');
	});
	it('counts such a change as made when it was, whatever that person did since', async () => {
		on(a, { k: 'rename', h: 0, name: 1 });
		on(b, { k: 'rename', h: 0, name: 2 });
		on(a, { k: 'rename', h: 1, name: 3 });
		carry(a, () => name(a, 'carried'));
		await meet();
		expect(habit(a, FROM)!.name).toBe('name 2');
	});
	it('stays undone when a person took it back, also before anyone heard of it', async () => {
		carry(a, () => (name(a, 'carried'), make(a)));
		save(a, () => (name(a, FROM), a.sqlite.exec("DELETE FROM habit WHERE id = 'next'")));
		carry(b, () => (name(b, 'carried'), make(b)));
		await meet();
		for (const r of [a, b]) expect([habit(r, FROM)!.name, habit(r, 'next')]).toEqual([FROM, undefined]);
	});
});

describe('two devices change settings', () => {
	const stored = (r: Replica) => JSON.parse(one(r, 'SELECT data FROM settings')!.data as string) as { [k: string]: unknown; views: { saved: { id: string; n?: number }[]; open: object } };
	/** A save as the app makes one: everything it reads, written out, with one thing changed. */
	const set = (r: Replica, change: (s: ReturnType<typeof stored>) => void) => {
		const s = readSettings(stored(r)) as ReturnType<typeof stored>;
		change(s);
		sql(r, 'UPDATE settings SET data = ?', JSON.stringify(s));
	};
	const views = (r: Replica) => stored(r).views.saved.map((v) => v.id);

	it('keeps both, though each save writes all of them', async () => {
		set(a, (s) => (s.dayNote = true));
		set(b, (s) => (s.scheme = 'dark'));
		await meet();
		for (const r of [a, b]) expect(stored(r)).toMatchObject({ dayNote: true, scheme: 'dark' });
	});
	it('keeps a view that each of them saved, and the order of the later one', async () => {
		set(a, (s) => s.views.saved.unshift({ id: 'from a' }));
		set(b, (s) => s.views.saved.push({ id: 'from b' }));
		await meet();
		for (const r of [a, b]) expect(views(r)).toEqual(['k1', 'k2', 'from b', 'from a']);
	});
	it('leaves what one of them made of the views both start with', async () => {
		const start = (r: Replica) => {
			group.tick(1000);
			r.capture.carried([], () => {
				const s = stored(r);
				s.views.saved = [{ id: 's1' }, { id: 's2' }, { id: 's3' }].map((v) => ({ ...v, n: 1 }));
				r.sqlite.prepare('UPDATE settings SET data = ?').run(JSON.stringify(s));
			});
		};
		start(a);
		set(a, (s) => (s.views.saved = [{ id: 's3', n: 1 }, { id: 's1', n: 5 }]));
		set(b, (s) => (s.dayNote = true));
		start(b);
		await meet();
		for (const r of [a, b]) expect(stored(r).views.saved).toEqual([{ id: 's3', n: 1 }, { id: 's1', n: 5 }]);
	});
	it('keeps a change to one view while another is deleted', async () => {
		set(a, (s) => s.views.saved.splice(0, 1));
		set(b, (s) => Object.assign(s.views.saved[1], { n: 5 }));
		await meet();
		for (const r of [a, b]) expect(stored(r).views.saved).toEqual([{ id: 'k2', n: 5 }]);
	});
	it('leaves where each of them is alone', async () => {
		set(a, (s) => (s.timeZone = 'Europe/Berlin'));
		set(b, (s) => (s.timeZone = 'Asia/Tokyo'));
		expect(await a.engine.publish()).toBe(0);
		await meet();
		expect([stored(a).timeZone, stored(b).timeZone]).toEqual(['Europe/Berlin', 'Asia/Tokyo']);
	});
	it('leaves a page set to open a view the other deleted, for when the view comes back', async () => {
		const gone = stored(a).views.saved[1];
		set(a, (s) => s.views.saved.pop());
		set(b, (s) => (s.views.open = { ...s.views.open, today: 'k2' }));
		await meet();
		expect(readSettings(stored(b))).toMatchObject({ views: { open: { k1: 'k1' } } });
		set(b, (s) => (s.scheme = 'dark'));
		set(a, (s) => s.views.saved.push(gone));
		await meet();
		for (const r of [a, b]) expect(stored(r).views.open).toEqual({ k1: 'k1', today: 'k2' });
	});
	it('opens no page with a view again that was deleted and is saved anew elsewhere', async () => {
		set(a, (s) => s.views.saved.splice(0, 1));
		group.tick(1000);
		set(b, (s) => Object.assign(s.views.saved[0], { n: 9 }));
		await meet();
		for (const r of [a, b]) expect([readSettings(stored(r)).views, views(r)]).toMatchObject([{ open: {} }, ['k2', 'k1']]);
	});
});

describe('a new device that starts from a snapshot', () => {
	it('changes what it got there, also where its clock is behind', async () => {
		on(a, { k: 'rename', h: 0, name: 1 });
		await a.snapshot();
		group.folder.heal();
		group.skew(1, -60_000);
		const c = (await group.newcomer(b))!;
		sql(c, "UPDATE habit SET name = 'on the new one' WHERE id = ?", HABITS[0]);
		await meet();
		expect(habit(a, HABITS[0])!.name).toBe('on the new one');
	});
	it('brings back nothing that was deleted before, and hears of what is deleted after', async () => {
		on(a, { k: 'delete', h: 0, within: false });
		await a.snapshot();
		group.folder.heal();
		const c = (await group.newcomer(a))!;
		on(b, { k: 'rename', h: 0, name: 1 }, { k: 'delete', h: 1, within: false });
		await meet();
		expect(registers(c)).toEqual(registers(a));
		for (const r of [a, b, c]) for (const id of [HABITS[0], HABITS[1]]) expect(habit(r, id)).toBeUndefined();
	});
});

describe('what is not sent', () => {
	it('is a save that changed nothing', async () => {
		on(a, { k: 'resave', h: 0 });
		expect(await a.engine.publish()).toBe(0);
	});
	it('is the plan of a day whose log was saved as it was, where this device plans it otherwise by now', async () => {
		on(a, { k: 'judge', h: 0, d: 0, how: { picks: '{"slot":"judged"}' } }, { k: 'resave', h: 0 });
		expect(await a.engine.publish()).toBe(0);
	});
	it('is a day that was only worked out', async () => {
		on(a, { k: 'look', h: 1, d: 1 });
		expect(await a.engine.publish()).toBe(0);
	});
	it('is a day opened again after Undo, before the days it had came back', async () => {
		on(a, { k: 'delete', h: 0, within: false });
		await meet();
		on(a, { k: 'undelete', days: false, look: true });
		// Only that the habit is back.
		expect(await a.engine.publish()).toBe(1);
		await meet();
		for (const r of [a, b]) expect(setsOf(r, HABITS[0], DATES[0])).toEqual([5]);
	});
	it('is what a device picked for a day that nobody logged yet, also where someone had', async () => {
		const picks = (r: Replica) => one(r, 'SELECT picks FROM occurrence WHERE id = ?', occurrenceIdOf(HABITS[1], DATES[1]))!.picks;
		on(a, { k: 'log', h: 1, d: 1, sets: [1], note: null });
		await meet();
		on(a, { k: 'clear', h: 1, d: 1, how: 'empty' });
		await meet();
		sql(b, `UPDATE occurrence SET picks = '{"slot":"mine"}' WHERE habit_id = ?`, HABITS[1]);
		expect(await b.engine.publish()).toBe(0);
		await meet();
		expect(picks(b)).toBe('{"slot":"mine"}');
		expect(picks(a)).not.toBe(picks(b));
	});
	it('is a habit made and deleted in between', async () => {
		on(a, { k: 'add', name: 1, inside: null });
		a.sqlite.exec("DELETE FROM habit WHERE id = 'made-0-0'");
		expect(await a.engine.publish()).toBe(0);
	});
	it('is what arrived from others', async () => {
		on(b, { k: 'delete', h: 0, within: true });
		await b.engine.publish();
		group.folder.heal();
		await a.engine.pull();
		expect(await a.engine.publish()).toBe(0);
	});
});

describe('a crash', () => {
	it.each(['before file', 'after file'] as const)('%s has the changes go out next time, once', async (at) => {
		on(a, { k: 'rename', h: 0, name: 1 });
		await group.crash(a, 'publish', at);
		await meet();
		expect(habit(b, HABITS[0])!.name).toBe('name 1');
		expect(a.db.all('SELECT * FROM sync_outbox')).toEqual([]);
	});
});

describe('a wrong clock', () => {
	it('far ahead has its changes wait until their time', async () => {
		const ahead = TUNING.maxFutureMs + 60_000;
		group.skew(1, ahead);
		on(b, { k: 'rename', h: 0, name: 5 });
		await b.engine.publish();
		group.folder.heal();
		expect((await a.engine.pull()).held).toMatchObject([{ why: 'future' }]);
		expect(habit(a, HABITS[0])!.name).toBe(HABITS[0]);
		group.tick(ahead);
		await meet();
		expect(habit(a, HABITS[0])!.name).toBe('name 5');
	});
	it('behind still has a change made after reading win', async () => {
		on(a, { k: 'rename', h: 0, name: 1 });
		await meet();
		group.skew(1, -3_600_000);
		on(b, { k: 'rename', h: 0, name: 2 });
		await meet();
		expect(habit(a, HABITS[0])!.name).toBe('name 2');
	});
});
