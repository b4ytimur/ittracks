// The habit page's server side, by hand: a habit made from a group's or routine's page starts inside it, a group or
// routine can be chosen from the start page, a new habit opens on its own page, and a pause says why it wasn't
// saved and hands back what its Undo needs. Against a real (in-memory) database.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { habitForm } from '#lib/forms.ts';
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
const loaded = (id: string, query = '') => (load as unknown as (e: unknown) => Record<string, unknown> & { habit: { parentId: string | null; schedule: { kind: string } | null } })(event(id, query));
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
