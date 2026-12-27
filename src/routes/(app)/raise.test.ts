// Today's "raise the targets?" answered by hand, as Today and the habit's page post it: Raise says what it raised and
// hands back an Undo that puts the targets and the count back; Not yet keeps them with an Undo that brings the
// suggestion back. Against a real (in-memory) database, through Today's own form actions.
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { habit, occurrence, slot } from '#lib/server/db/schema.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { restoreSnapshot } from '#lib/server/snapshot.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { fewLines, type RaiseLine } from '#lib/engine/progression.ts';

let me: string;
let today: string;

/** Post one of Today's form actions. */
async function post(name: string, fields: Record<string, string | string[]>, from = './+page.server', params = {}) {
	const { actions } = (from === './+page.server' ? await import('./+page.server') : await import('./habits/[id]/+page.server')) as { actions: Record<string, unknown> };
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) body.append(k, x);
	try {
		return (await (actions[name] as (e: unknown) => unknown)({ request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, params, cookies: { get: () => undefined } })) as Record<string, unknown>;
	} catch (e) {
		return e as Record<string, unknown>;
	}
}

/** A habit with one Task whose Reps target is 10, raised by 2 steps after 6 days at target. */
function strong(name: string, progression: object | null = { after: 6, by: 2, unit: 'steps' }) {
	const m = randomUUID();
	const t = saveTask(me, null, taskForm.parse({ name: `${name} push-ups`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Reps', type: 'count', repeats: false, step: 1 }], parts: [] }))!;
	const v = randomUUID();
	const s = randomUUID();
	const id = saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: addDays(today, -10), variants: [{ id: v, name: 'A', slots: [{ id: s, taskId: t, fillRule: null, sets: null, targets: { [m]: 10 } }] }], schedule: { kind: 'interval', every: 1, start: addDays(today, -10), variantId: v }, progression }), today)!;
	return { id, slotId: s, metric: m };
}
/** A habit with a day for each list, each Task with the Reps it aims at. */
function split(name: string, days: Record<string, [task: string, reps: number][]>) {
	const metricOf: Record<string, string> = {};
	const taskOf: Record<string, string> = {};
	for (const task of new Set(Object.values(days).flat().map(([t]) => t))) {
		metricOf[task] = randomUUID();
		taskOf[task] = saveTask(me, null, taskForm.parse({ name: `${name} ${task}`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: metricOf[task], name: 'Reps', type: 'count', repeats: false, step: 1 }], parts: [] }))!;
	}
	const variants = Object.entries(days).map(([day, tasks]) => ({ id: randomUUID(), name: day, slots: tasks.map(([t, reps]) => ({ id: randomUUID(), taskId: taskOf[t], fillRule: null, sets: null, targets: { [metricOf[t]]: reps } })) }));
	const start = addDays(today, -10);
	const id = saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: start, variants, schedule: { kind: 'rotation', step: 'variant', order: variants.map((v) => ({ variantId: v.id, restDays: 0 })), onMiss: 'wait', weekdays: [], start }, progression: { after: 6, by: 2, unit: 'steps' } }), today)!;
	return { id, reps: () => variants.map((v) => v.slots.map((s) => Object.values(targets(s.id)!)[0])), slots: variants.map((v) => v.slots.map((s) => s.id)) };
}
const targets = (slotId: string) => db.select().from(slot).where(eq(slot.id, slotId)).get()?.targets;
const since = (id: string) => db.select({ from: habit.progressionFrom }).from(habit).where(eq(habit.id, id)).get()?.from ?? null;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('raise', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
});

describe('Raise', () => {
	it('raises the targets, says what each became, and its Undo puts them and the count back', async () => {
		const h = strong('Strong');
		const r = (await post('raise', { habit: h.id })) as { raised: { habit: string; name: string; lines: string[] }; undo: string };
		expect(r.raised).toEqual({ habit: h.id, name: 'Strong', lines: ['Strong push-ups: Reps 10→12'], left: 0 });
		expect(targets(h.slotId)).toEqual({ [h.metric]: 12 });
		expect(since(h.id)).toBe(today);
		expect(restoreSnapshot(me, r.undo)).toBe(true);
		expect(targets(h.slotId)).toEqual({ [h.metric]: 10 });
		expect(since(h.id)).toBeNull();
	});
	it('says why when the habit has no raise set any more', async () => {
		const h = strong('Plain', null);
		const r = (await post('raise', { habit: h.id })) as { status: number; data: { error: string } };
		expect(r.status).toBe(400);
		expect(r.data.error).toBe('The targets of Plain aren’t raised: it has no Raise targets line any more.');
		expect(targets(h.slotId)).toEqual({ [h.metric]: 10 });
	});
});

describe('Raise, for some of the Tasks', () => {
	it('raises the one picked, says how many stay, starts the count again, and Undo puts it back', async () => {
		const h = split('Lift', { A: [['bench', 10], ['row', 20], ['curl', 30]] });
		const r = (await post('raise', { habit: h.id, slot: [h.slots[0][0]] })) as { raised: unknown; undo: string };
		expect(r.raised).toEqual({ habit: h.id, name: 'Lift', lines: ['Lift bench: Reps 10→12'], left: 2 });
		expect(h.reps()).toEqual([[12, 20, 30]]);
		expect(since(h.id)).toBe(today);
		expect(restoreSnapshot(me, r.undo)).toBe(true);
		expect(h.reps()).toEqual([[10, 20, 30]]);
	});
	it('raises nothing when a Task picked isn’t there any more', async () => {
		const h = split('Press', { A: [['bench', 10], ['row', 20]] });
		const r = (await post('raise', { habit: h.id, slot: [h.slots[0][0], randomUUID()] })) as { status: number; data: { error: string } };
		expect(r).toMatchObject({ status: 400, data: { error: expect.stringMatching(/Look at the list again/) } });
		expect(h.reps()).toEqual([[10, 20]]);
		expect(since(h.id)).toBeNull();
	});
	it('gives a Task one line while its targets are the same in every Variant, and a line each when they differ', async () => {
		const { previewRaise } = await import('#lib/server/today.ts');
		const h = split('Split', { Push: [['bench', 10], ['core', 5]], Pull: [['bench', 10], ['core', 8]] });
		const lines = previewRaise({ after: 6, by: 2, unit: 'steps' }, db.select().from(slot).where(eq(slot.id, h.slots[0][0])).all().concat(db.select().from(slot).where(eq(slot.id, h.slots[1][0])).all()).map((s) => s.variantId!));
		expect(lines).toEqual([
			{ slots: [h.slots[0][0], h.slots[1][0]], name: 'Split bench', what: 'Reps 10→12' },
			{ slots: [h.slots[0][1]], name: 'Split core (Push)', what: 'Reps 5→7' },
			{ slots: [h.slots[1][1]], name: 'Split core (Pull)', what: 'Reps 8→10' }
		]);
	});
	it('asks which, from Raise targets now, and raises only those', async () => {
		const h = split('Now', { A: [['bench', 10], ['row', 20]] });
		const asked = (await post('raiseNow', {}, 'habit', { id: h.id })) as { pick: RaiseLine[] };
		expect(asked).toEqual({ pick: [{ slots: [h.slots[0][0]], name: 'Now bench', what: 'Reps 10→12' }, { slots: [h.slots[0][1]], name: 'Now row', what: 'Reps 20→22' }] });
		expect(h.reps()).toEqual([[10, 20]]);
		const r = (await post('raiseNow', { slot: asked.pick[1].slots }, 'habit', { id: h.id })) as { raised: string[]; left: number };
		expect(r).toMatchObject({ raised: ['Now row: Reps 20→22'], left: 1 });
		expect(h.reps()).toEqual([[10, 22]]);
	});
	it('cuts a long list short in a sentence only', () => {
		expect(fewLines(['a', 'b', 'c', 'd'])).toEqual(['a', 'b', 'c', 'd']);
		expect(fewLines(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'and 2 more']);
	});
});

describe('Not yet', () => {
	it('keeps the targets, starts the count again, and its Undo brings the suggestion back', async () => {
		const h = strong('Steady');
		const r = (await post('notYet', { habit: h.id })) as { kept: { habit: string; name: string; after: number }; undo: string };
		expect(r.kept).toEqual({ habit: h.id, name: 'Steady', after: 6 });
		expect(targets(h.slotId)).toEqual({ [h.metric]: 10 });
		expect(since(h.id)).toBe(today);
		expect(restoreSnapshot(me, r.undo)).toBe(true);
		expect(since(h.id)).toBeNull();
	});
	it('refuses a habit that isn’t yours', async () => {
		expect(((await post('notYet', { habit: randomUUID() })) as { status: number }).status).toBe(404);
	});
});

describe("the habit's page", () => {
	it('hands over the raise Today suggests, and none once it is answered', async () => {
		const { load } = await import('./habits/[id]/+page.server');
		const loaded = (id: string) =>
			(load as unknown as (e: unknown) => { raise: { hits: number; changes: RaiseLine[] } | null })({ locals: { account: { id: me } }, params: { id }, url: new URL(`http://x/habits/${id}`), cookies: { get: () => undefined } });
		expect(loaded(strong('Boulder').id).raise).toBeNull();
		const h = strong('Climb');
		for (let n = 6; n >= 1; n--) db.insert(occurrence).values({ id: randomUUID(), habitId: h.id, date: addDays(today, -n), status: 'done', level: 'target' }).run();
		expect(loaded(h.id).raise).toMatchObject({ hits: 6, changes: [{ slots: [h.slotId], name: 'Climb push-ups', what: 'Reps 10→12' }] });
		await post('notYet', { habit: h.id });
		expect(loaded(h.id).raise).toBeNull();
	});
});
