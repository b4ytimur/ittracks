// The app icon's menu: a pinned habit's shortcut logs it. A habit to break has no day to open, so its shortcut logs a
// slip, and Today offers Undo for that slip. One archived or deleted waits off the menu. Against a real (in-memory) database.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { craving, habit, slip } from '#lib/server/db/schema.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { setIconTap, setPinned } from '#lib/server/settings.ts';
import { habitForm } from '#lib/forms.ts';
import { GET } from './+server';
import { load } from '../(app)/q/[habit]/+page.server';

let me: string;
let snacks: string;
let reading: string;
const start = '2020-01-01';

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('app-icon-menu', 'correct horse battery');
	snacks = saveHabit(me, null, habitForm.parse({ name: 'Snacks', direction: 'break', startDate: start, variants: [], schedule: null }), start)!;
	const v = crypto.randomUUID();
	reading = saveHabit(me, null, habitForm.parse({ name: 'Read', direction: 'build', startDate: start, variants: [{ id: v, name: 'A', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v } }), start)!;
	setPinned(me, reading, true);
	setPinned(me, snacks, true);
});

const shortcuts = async () => {
	const res = await (GET as unknown as (e: unknown) => Promise<Response>)({ locals: { account: { id: me } } });
	return ((await res.json()) as { shortcuts: { name: string; url: string }[] }).shortcuts;
};

/** Follow a shortcut signed in, as a tap on it does: what it says on Today, from its flash cookie. */
const follow = (url: string, habit: string) => {
	const jar: Record<string, string> = {};
	const event = {
		locals: { account: { id: me } },
		params: { habit },
		url: new URL(`http://x${url}`),
		// No page opened it: the phone did.
		request: new Request(`http://x${url}`, { headers: { 'sec-fetch-site': 'none' } }),
		cookies: { get: (k: string) => jar[k], set: (k: string, v: string) => (jar[k] = v) }
	};
	try {
		(load as unknown as (e: unknown) => unknown)(event);
	} catch (thrown) {
		expect(thrown).toMatchObject({ status: 303, location: '/' });
	}
	const raw = Object.values(jar)[0];
	return raw ? (JSON.parse(raw) as { kind: string; text: string; slip?: string; craving?: string }) : null;
};

describe('the app icon menu', () => {
	it('opens a habit to build as its quick log', async () => {
		expect((await shortcuts()).find((s) => s.url.startsWith(`/q/${reading}`))).toMatchObject({ name: 'Log Read', url: `/q/${reading}` });
	});

	it('logs a slip for a pinned habit to break, with what Undo needs', async () => {
		const s = (await shortcuts()).find((x) => x.url.startsWith(`/q/${snacks}`))!;
		expect(s.name).toBe('Log a slip: Snacks');
		const said = follow(s.url, snacks);
		const slips = db.select().from(slip).where(eq(slip.habitId, snacks)).all();
		expect(slips).toHaveLength(1);
		expect(said).toMatchObject({ kind: 'did', slip: slips[0].id });
		expect(said?.text).toContain('Snacks: slip logged');
	});

	it('counts a resisted craving instead when it is set to, with what Undo needs', async () => {
		setIconTap(me, snacks, 'resisted');
		const s = (await shortcuts()).find((x) => x.url.startsWith(`/q/${snacks}`))!;
		expect(s).toMatchObject({ name: 'Resisted: Snacks', url: `/q/${snacks}?craving=1` });
		const before = db.select().from(slip).where(eq(slip.habitId, snacks)).all().length;
		const said = follow(s.url, snacks);
		const resisted = db.select().from(craving).where(eq(craving.habitId, snacks)).all();
		expect(resisted).toHaveLength(1);
		expect(said).toMatchObject({ kind: 'did', text: 'Snacks: craving resisted', craving: resisted[0].id });
		expect(db.select().from(slip).where(eq(slip.habitId, snacks)).all()).toHaveLength(before);
		setIconTap(me, snacks, 'slip');
		expect((await shortcuts()).map((x) => x.name)).toContain('Log a slip: Snacks');
	});

	it('leaves out a pinned habit that is archived or deleted, so the next takes its place', async () => {
		const v = crypto.randomUUID();
		const walk = saveHabit(me, null, habitForm.parse({ name: 'Walk', direction: 'build', startDate: start, variants: [{ id: v, name: 'A', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v } }), start)!;
		setPinned(me, walk, true);
		expect((await shortcuts()).map((s) => s.name)).toContain('Log Walk');
		db.update(habit).set({ deleteAfter: new Date(Date.now() + 60_000) }).where(eq(habit.id, walk)).run();
		expect((await shortcuts()).map((s) => s.name)).not.toContain('Log Walk');
		db.update(habit).set({ deleteAfter: null, archived: true }).where(eq(habit.id, reading)).run();
		expect((await shortcuts()).map((s) => s.name)).toEqual(['Log a slip: Snacks', 'Today']);
	});
});
