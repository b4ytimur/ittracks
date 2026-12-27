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

let me: string;
let today: string;

/** Post one of Today's form actions. */
async function post(name: string, fields: Record<string, string>) {
	const { actions } = await import('./+page.server');
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	try {
		return (await (actions[name] as (e: unknown) => unknown)({ request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, cookies: { get: () => undefined } })) as Record<string, unknown>;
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
		expect(r.raised).toEqual({ habit: h.id, name: 'Strong', lines: ['Strong push-ups: Reps 10→12'] });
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
			(load as unknown as (e: unknown) => { raise: { hits: number; changes: string[] } | null })({ locals: { account: { id: me } }, params: { id }, url: new URL(`http://x/habits/${id}`), cookies: { get: () => undefined } });
		expect(loaded(strong('Boulder').id).raise).toBeNull();
		const h = strong('Climb');
		for (let n = 6; n >= 1; n--) db.insert(occurrence).values({ id: randomUUID(), habitId: h.id, date: addDays(today, -n), status: 'done', level: 'target' }).run();
		expect(loaded(h.id).raise).toMatchObject({ hits: 6, changes: ['Climb push-ups: Reps 10→12'] });
		await post('notYet', { habit: h.id });
		expect(loaded(h.id).raise).toBeNull();
	});
});
