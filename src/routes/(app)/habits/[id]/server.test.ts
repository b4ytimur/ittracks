// The habit page's server side, by hand: a habit made from a group's or routine's page starts inside it, a group or
// routine can be chosen from the start page, a new habit opens on its own page, and a pause says why it wasn't
// saved and hands back what its Undo needs. Against a real (in-memory) database.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { restoreSnapshot } from '#lib/server/snapshot.ts';
import { getSettings } from '#lib/server/settings.ts';
import { slot } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { habitForm, taskForm } from '#lib/forms.ts';
import { actions, load } from './+page.server';

let me: string;
const today = '2026-12-01';
const uuid = () => crypto.randomUUID();
const event = (id: string, query = '', body?: FormData) => ({
	locals: { account: { id: me } },
	params: { id },
	url: new URL(`http://x/habits/${id}${query}`),
	cookies: { get: () => undefined },
	request: new Request('http://x/', { method: 'POST', body })
});
const loaded = (id: string, query = '') => (load as unknown as (e: unknown) => Record<string, unknown> & { habit: { parentId: string | null; schedule: { kind: string } | null }; fromTask?: unknown })(event(id, query));
const post = async (name: keyof typeof actions, id: string, fields: Record<string, string>) => {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	try {
		return await (actions[name] as (e: unknown) => unknown)(event(id, '', body));
	} catch (thrown) {
		return thrown;
	}
};
const plain = (name: string, schedule: object, slots: object[] = []) => {
	const v = uuid();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: today, variants: [{ id: v, name: 'A', slots }], schedule: { variantId: v, ...schedule } }), today)!;
};

let routine: string;
let group: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('habit-page', 'correct horse battery');
	routine = plain('Morning', { kind: 'interval', every: 1, start: today });
	group = saveHabit(me, null, habitForm.parse({ name: 'Health', direction: 'build', startDate: today, variants: [], schedule: { kind: 'group', target: null, minimum: null } }), today)!;
	// Inside the routine already, so it is listed as one that holds habits.
	const v = uuid();
	saveHabit(me, null, habitForm.parse({ name: 'Water', direction: 'build', startDate: today, parentId: routine, variants: [{ id: v, name: 'A', slots: [] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } }), today);
});

describe('a new habit by hand', () => {
	it('starts inside the routine whose page it was made from, following its days', () => {
		const d = loaded('new', `?mode=full&parent=${routine}`);
		expect(d.habit.parentId).toBe(routine);
		expect(d.habit.schedule?.kind).toBe('follow');
	});

	it('starts inside a group with a schedule of its own', () => {
		const d = loaded('new', `?mode=full&parent=${group}`);
		expect(d.habit.parentId).toBe(group);
		expect(d.habit.schedule?.kind).not.toBe('follow');
	});

	it('ignores a parent it can’t sit in, and takes a habit with no Tasks, which becomes a routine', () => {
		const bare = plain('Tidy', { kind: 'interval', every: 1, start: today });
		expect(loaded('new', `?mode=full&parent=${uuid()}`).habit.parentId).toBeNull();
		expect(loaded('new', `?mode=full&parent=${bare}`).habit.parentId).toBe(bare);
	});

	it('can be made as a group or a routine from the start page, in the full editor', () => {
		const g = loaded('new', '?make=group');
		expect(g.mode).toBe('full');
		expect(g.make).toBe('group');
		expect(g.habit.schedule?.kind).toBe('group');
		const r = loaded('new', '?make=routine');
		expect(r.make).toBe('routine');
		expect(loaded('new', '?make=nonsense').make).toBeNull();
	});

	it('never starts a group inside a routine, nor a copy that can’t sit where it was asked', () => {
		const g = loaded('new', `?make=group&parent=${routine}`);
		expect(g.habit.schedule?.kind).toBe('group');
		expect(g.habit.parentId).toBeNull();
		expect(loaded('new', `?make=group&parent=${group}`).habit.parentId).toBe(group);
		// A copy of a group into a routine, or of a tracker into either, stays where it was.
		expect(loaded('new', `?from=${group}&parent=${routine}`).habit.parentId).toBeNull();
		const v = uuid();
		const tracker = saveHabit(me, null, habitForm.parse({ name: 'Weight', direction: 'build', scoring: 'track', startDate: today, variants: [{ id: v, name: 'A', slots: [] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } }), today)!;
		for (const into of [routine, group]) expect(loaded('new', `?from=${tracker}&parent=${into}`).habit.parentId).toBeNull();
		// A copy that can sit there goes in.
		expect(loaded('new', `?from=${group}&parent=${group}`).habit.parentId).toBe(group);
	});

	it('lists habits that hold habits first, each saying how many it holds', () => {
		const groups = loaded('new', '?mode=full').groups as { id: string; name: string; holds: number }[];
		expect(groups[0]).toMatchObject({ id: routine, holds: 1 });
		expect(groups.find((g) => g.name === 'Water')?.holds).toBe(0);
	});

	it('offers the habits that could go inside a group or routine, never one above it or already in it', () => {
		const movable = (loaded(routine).movable as { name: string }[]).map((m) => m.name);
		expect(movable).not.toContain('Water'); // already inside
		expect(movable).not.toContain('Morning'); // itself
		expect(movable).not.toContain('Health'); // a group never sits in a routine
		const intoGroup = (loaded(group).movable as { name: string }[]).map((m) => m.name);
		expect(intoGroup).toEqual(expect.arrayContaining(['Morning', 'Water']));
	});

	it('opens on its own page once saved, saying it was just made', async () => {
		const v = uuid();
		const payload = JSON.stringify({ name: 'Stretch', direction: 'build', startDate: today, variants: [{ id: v, name: 'A', slots: [] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v }, make: 'routine' });
		const r = (await post('save', 'new', { payload })) as { status: number; location: string };
		expect(r.status).toBe(303);
		expect(r.location).toMatch(/^\/habits\/[0-9a-f-]{36}\?added=routine$/);
		const id = r.location.split('/')[2].split('?')[0];
		expect(loaded(id, '?added=routine').justAdded).toBe('routine');
		expect(loaded(id).justAdded).toBeNull();
	});

	it('puts a new habit to break in the app icon’s menu when its box is ticked, and never a group', async () => {
		const save = async (form: object) => {
			const r = (await post('save', 'new', { payload: JSON.stringify({ startDate: today, ...form, pinned: true }) })) as { location: string };
			return r.location.split('/')[2].split('?')[0];
		};
		const slips = await save({ name: 'Late snacks', direction: 'break', variants: [], schedule: null });
		const kept = await save({ name: 'Kept', direction: 'build', variants: [], schedule: { kind: 'group', target: null, minimum: null }, make: 'group' });
		const pinned = getSettings(me).pinned;
		expect(pinned).toContain(slips);
		expect(pinned).not.toContain(kept);
	});
});

describe('a new habit made from a Task', () => {
	it('starts with that Task in its first Slot, named after it until it has a name of its own', () => {
		const t = saveTask(me, null, taskForm.parse({ name: 'Hill walk', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;
		const d = loaded('new', `?mode=full&task=${t}`) as unknown as { habit: { name: string; variants: { name: string; slots: { taskId: string | null }[] }[] }; fromTask: { id: string; name: string } | null };
		expect(d.fromTask).toEqual({ id: t, name: 'Hill walk' });
		expect(d.habit.name).toBe('Hill walk');
		expect(d.habit.variants).toHaveLength(1);
		expect(d.habit.variants[0]).toMatchObject({ name: 'A', slots: [{ taskId: t }] });
		// Not for a group or a routine, a copy, or a Task that isn't in the Library.
		expect(loaded('new', `?make=group&task=${t}`).fromTask).toBeNull();
		expect(loaded('new', `?from=${routine}&task=${t}`).fromTask).toBeNull();
		expect(loaded('new', `?mode=full&task=${uuid()}`).fromTask).toBeNull();
	});
});

describe('raising targets now, from the progression line', () => {
	it('raises Target in every Slot by the habit’s own step, and Undo puts them back', async () => {
		const m = uuid();
		const t = saveTask(me, null, taskForm.parse({ name: 'Push-ups', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Reps', type: 'count', repeats: false, step: 1 }], parts: [] }))!;
		const v = uuid();
		const s = uuid();
		const id = saveHabit(me, null, habitForm.parse({ name: 'Strong', direction: 'build', startDate: today, variants: [{ id: v, name: 'A', slots: [{ id: s, taskId: t, fillRule: null, sets: null, targets: { [m]: 10 } }] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v }, progression: { after: 6, by: 2, unit: 'steps' } }), today)!;
		const r = (await post('raiseNow', id, {})) as { raised: string[]; undo: string };
		expect(r.raised).toEqual(['Push-ups: Reps 10→12']);
		expect(db.select().from(slot).where(eq(slot.id, s)).get()?.targets).toEqual({ [m]: 12 });
		expect(restoreSnapshot(me, r.undo)).toBe(true);
		expect(db.select().from(slot).where(eq(slot.id, s)).get()?.targets).toEqual({ [m]: 10 });
	});

	it('says why nothing was raised: no step set, or no number target', async () => {
		const none = (await post('raiseNow', routine, {})) as { status: number; data: { error: string } };
		expect(none).toMatchObject({ status: 400, data: { error: expect.stringMatching(/set how much to raise them by/) } });
		const v = uuid();
		const bare = saveHabit(me, null, habitForm.parse({ name: 'Bare', direction: 'build', startDate: today, variants: [{ id: v, name: 'A', slots: [] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v }, progression: { after: 6, by: 5, unit: 'percent' } }), today)!;
		const empty = (await post('raiseNow', bare, {})) as { status: number; data: { error: string } };
		expect(empty.data.error).toMatch(/no Task under What you do has a number target/);
	});
});

describe('pausing a habit from its page', () => {
	it('says why a pause wasn’t saved, in the words of the check', async () => {
		const r = (await post('pause', routine, { start: '2026-12-05', end: '2026-12-02', note: '' })) as { status: number; data: { error: string } };
		expect(r.status).toBe(400);
		expect(r.data.error).toBe('Pick a start and an end date, the end not before the start.');
	});

	it('takes past days, and hands back what Undo needs both ways', async () => {
		const added = (await post('pause', routine, { start: '2026-11-20', end: '2026-11-24', note: 'Sick days' })) as { paused: string };
		expect(added.paused).toMatch(/^[0-9a-f-]{36}$/);
		const gone = (await post('unpause', routine, { id: added.paused })) as { unpaused: { start: string; end: string; note: string } };
		expect(gone.unpaused).toEqual({ start: '2026-11-20', end: '2026-11-24', note: 'Sick days' });
		const again = (await post('unpause', routine, { id: added.paused })) as { status: number };
		expect(again.status).toBe(404);
	});
});
