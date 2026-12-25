// What people expect when two devices were used at the same time. Convergence says every device agrees;
// these say on what.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TUNING } from '#lib/sync/types.ts';
import { occurrenceIdOf } from '../../ids';
import { openGroup } from './group';
import { problems, registers } from './look';
import { act, type Hands, type Op } from './ops';
import { DATES, HABITS, type Replica } from './replica';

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

describe('what is not sent', () => {
	it('is a save that changed nothing', async () => {
		on(a, { k: 'resave', h: 0 });
		expect(await a.engine.publish()).toBe(0);
	});
	it('is a day that was only worked out', async () => {
		on(a, { k: 'look', h: 1, d: 1 });
		expect(await a.engine.publish()).toBe(0);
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
