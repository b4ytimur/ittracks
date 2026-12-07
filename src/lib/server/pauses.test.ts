// A vacation changed where it stands: its dates or note move, and only the days it stops or starts covering count again,
// so ending one early never brings back the misses of the days already away. The app icon's menu says which habit left,
// and an archived habit in it holds no place. Before another grouping is first, members in none are put in the first.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence, tag } from './db/schema';
import { createAccount } from './auth';
import { getGroupings, getSettings, keepInFirst, pinsNow, saveSettings, setPinned, setPins, waitingPins } from './settings';
import { settleAll, userToday } from './today';
import { saveHabit } from './repo/habits';
import { addPause, changePause, pausesOf } from './pauses';
import { habitForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';

let me: string;
let today: string;
let n = 0;
const d = (k: number) => addDays(today, k);
const missedOn = (habitId: string, date: string) => !!db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date), eq(occurrence.status, 'missed'))).get();

async function fresh() {
	me = await createAccount(`pauses-${n++}`, 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
}
/** A tick-off habit due every day from `ago` days back. */
function daily(name: string, ago: number): string {
	const v = randomUUID();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-ago), variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start: d(-ago), variantId: v } }), today)!;
}

beforeAll(() => {
	migrate(db, { migrationsFolder: './drizzle' });
});

describe('changing a vacation', () => {
	it('ended today keeps the days away paused, and today counts', async () => {
		await fresh();
		const h = daily('Read', 10);
		const v = addPause(me, null, d(-4), d(5), 'Trip', today);
		if ('error' in v) throw new Error(v.error);
		settleAll(me, today);
		expect(missedOn(h, d(-2))).toBe(false);
		const r = changePause(me, v.id, d(-4), d(-1), 'Trip', today);
		expect(r).toMatchObject({ was: { start: d(-4), end: d(5), note: 'Trip' } });
		settleAll(me, today);
		expect(pausesOf(me, null)).toMatchObject([{ start: d(-4), end: d(-1), note: 'Trip' }]);
		// The days away stay paused; a day before it, never covered, is missed as it was.
		for (const k of [-4, -3, -2, -1]) expect(missedOn(h, d(k)), `day ${k}`).toBe(false);
		expect(missedOn(h, d(-6))).toBe(true);
	});
	it('moved later, the days it no longer covers count again; moved back, they are paused again', async () => {
		await fresh();
		const h = daily('Walk', 10);
		const v = addPause(me, null, d(-6), d(-2), null, today);
		if ('error' in v) throw new Error(v.error);
		settleAll(me, today);
		changePause(me, v.id, d(-3), d(-2), null, today);
		settleAll(me, today);
		expect(missedOn(h, d(-5))).toBe(true);
		expect(missedOn(h, d(-3))).toBe(false);
		changePause(me, v.id, d(-6), d(-2), null, today);
		settleAll(me, today);
		expect(missedOn(h, d(-5))).toBe(false);
	});
	it('a change to the note alone moves no day, and dates that cannot be are refused', async () => {
		await fresh();
		const v = addPause(me, null, d(1), d(3), null, today);
		if ('error' in v) throw new Error(v.error);
		expect(changePause(me, v.id, d(1), d(3), 'Visiting family', today)).toMatchObject({ was: { note: null } });
		expect(pausesOf(me, null)[0].note).toBe('Visiting family');
		expect(changePause(me, v.id, d(3), d(1), null, today)).toEqual({ error: 'Pick a start and an end date, the end not before the start.' });
		expect(changePause(me, randomUUID(), d(1), d(3), null, today)).toEqual({ error: 'That pause is already gone.' });
	});
});

describe('the app icon’s menu', () => {
	it('a fifth pin names the one that left, and the list it was', async () => {
		await fresh();
		const ids = ['A', 'B', 'C', 'D', 'E'].map((x) => daily(x, 1));
		for (const id of ids.slice(0, 4)) expect(setPinned(me, id, true).dropped).toBeNull();
		const r = setPinned(me, ids[4], true);
		expect(r).toEqual({ was: ids.slice(0, 4), dropped: ids[0] });
		expect(getSettings(me).pinned).toEqual(ids.slice(1));
		expect(setPinned(me, ids[2], false)).toEqual({ was: ids.slice(1), dropped: null });
	});
	it('is set exactly, in order, with only the account’s own habits that are not archived, four at most', async () => {
		await fresh();
		const ids = ['A', 'B', 'C', 'D', 'E'].map((x) => daily(x, 1));
		db.update(habit).set({ archived: true }).where(eq(habit.id, ids[1])).run();
		expect(setPins(me, [ids[3], ids[1], randomUUID(), ids[0], ids[0], ids[2], ids[4]])).toEqual({ was: [], now: [ids[3], ids[0], ids[2], ids[4]] });
		expect(setPins(me, []).was).toEqual([ids[3], ids[0], ids[2], ids[4]]);
		expect(getSettings(me).pinned).toEqual([]);
	});
	it('takes a habit to break, whose shortcut logs a slip, and pins no group anew', async () => {
		await fresh();
		const [a, b, c] = ['A', 'B', 'C'].map((x) => daily(x, 1));
		db.update(habit).set({ direction: 'break', schedule: null }).where(eq(habit.id, b)).run();
		db.update(habit).set({ schedule: { kind: 'group', target: 1, minimum: null } }).where(eq(habit.id, c)).run();
		expect(setPins(me, [b, a, c]).now).toEqual([b, a]);
		expect(getSettings(me).pinned).toEqual([b, a]);
	});
	it('keeps a habit to break pinned from its page through a change in Settings, and its Undo', async () => {
		await fresh();
		const [a, b, s] = ['A', 'B', 'Snacks'].map((x) => daily(x, 1));
		db.update(habit).set({ direction: 'break', schedule: null }).where(eq(habit.id, s)).run();
		setPinned(me, a, true);
		setPinned(me, s, true);
		// Add, as Settings sends it: the whole list in order.
		const r = setPins(me, [a, s, b]);
		expect(r).toEqual({ was: [a, s], now: [a, s, b] });
		// Take out, then Undo.
		const out = setPins(me, [a, b]);
		expect(setPins(me, out.was, true).now).toEqual([a, s, b]);
	});
	it('keeps every habit pinned already that is still there, a group too; an Undo puts back each of them', async () => {
		await fresh();
		const [a, b, g] = ['A', 'B', 'G'].map((x) => daily(x, 1));
		setPinned(me, a, true);
		setPinned(me, g, true);
		// Made a group after it was pinned: it stays until it is taken out.
		db.update(habit).set({ schedule: { kind: 'group', target: 1, minimum: null } }).where(eq(habit.id, g)).run();
		expect(setPins(me, [g, a, b]).now).toEqual([g, a, b]);
		const out = setPins(me, [a, b]);
		expect(out.now).toEqual([a, b]);
		expect(setPins(me, out.was, true).now).toEqual([g, a, b]);
		// Taken out without an Undo, it is not pinned again as a group.
		setPins(me, [a, b]);
		expect(setPins(me, [a, b, g]).now).toEqual([a, b]);
	});
	it('an archived habit waits off the menu and holds no place, so pinning another pushes none out', async () => {
		await fresh();
		const ids = ['A', 'B', 'C', 'D', 'E'].map((x) => daily(x, 1));
		for (const id of ids.slice(0, 4)) setPinned(me, id, true);
		db.update(habit).set({ archived: true }).where(eq(habit.id, ids[1])).run();
		expect(setPinned(me, ids[4], true).dropped).toBeNull();
		expect(getSettings(me).pinned).toEqual([ids[0], ids[2], ids[3], ids[4], ids[1]]);
		expect(waitingPins(me)).toEqual([{ id: ids[1], name: 'B', deleted: false }]);
		// Settings keeps it waiting while the menu changes, and takes it out only when asked.
		expect(setPins(me, [ids[4], ids[0], ids[2], ids[3], ids[1]]).now).toEqual([ids[4], ids[0], ids[2], ids[3], ids[1]]);
		expect(setPins(me, [ids[4], ids[0], ids[2], ids[3]]).now).toEqual([ids[4], ids[0], ids[2], ids[3]]);
		expect(waitingPins(me)).toEqual([]);
		// Back from the archive with the menu full, it is kept past the four until there is room; a new one is not.
		db.update(habit).set({ archived: false }).where(eq(habit.id, ids[1])).run();
		expect(setPins(me, [ids[4], ids[0], ids[2], ids[3], ids[1]]).now).toEqual([ids[4], ids[0], ids[2], ids[3]]);
		saveSettings(me, { pinned: [ids[4], ids[0], ids[2], ids[3], ids[1]] });
		expect(setPins(me, [ids[0], ids[4], ids[2], ids[3], ids[1]]).now).toEqual([ids[0], ids[4], ids[2], ids[3], ids[1]]);
	});
	it('the Undo of Take out puts back a waiting pin, and one past the four', async () => {
		await fresh();
		const ids = ['A', 'B', 'C', 'D', 'E'].map((x) => daily(x, 1));
		for (const id of ids.slice(0, 4)) setPinned(me, id, true);
		db.update(habit).set({ archived: true }).where(eq(habit.id, ids[1])).run();
		setPinned(me, ids[4], true);
		const was = getSettings(me).pinned;
		// Take out, as Settings sends it, then its Undo.
		expect(setPins(me, [ids[0], ids[2], ids[3], ids[4]]).was).toEqual(was);
		expect(waitingPins(me)).toEqual([]);
		expect(setPins(me, was, true).now).toEqual(was);
		expect(waitingPins(me).map((w) => w.id)).toEqual([ids[1]]);
		// Back from the archive with the menu full, it is past the four: taken out and undone, it is there again.
		db.update(habit).set({ archived: false }).where(eq(habit.id, ids[1])).run();
		setPins(me, [ids[0], ids[2], ids[3], ids[4]]);
		expect(setPins(me, was, true).now).toEqual(was);
		expect(pinsNow(me)).toEqual({ menu: [ids[0], ids[2], ids[3], ids[4]], over: [ids[1]], waiting: [] });
		// Without the Undo, one that isn't pinned is never kept past the four.
		setPins(me, [ids[0], ids[2], ids[3], ids[4]]);
		expect(setPins(me, was).now).toEqual([ids[0], ids[2], ids[3], ids[4]]);
	});
	it('one back from the archive waits past the four, and never pushes out the one pinned while it was away', async () => {
		await fresh();
		const ids = ['A', 'B', 'C', 'D', 'E'].map((x) => daily(x, 1));
		for (const id of ids.slice(0, 4)) setPinned(me, id, true);
		db.update(habit).set({ archived: true }).where(eq(habit.id, ids[1])).run();
		setPinned(me, ids[4], true);
		db.update(habit).set({ archived: false }).where(eq(habit.id, ids[1])).run();
		expect(pinsNow(me)).toEqual({ menu: [ids[0], ids[2], ids[3], ids[4]], over: [ids[1]], waiting: [] });
		// Pinning another takes out only the oldest in the menu, and names it; the one past the four stays there.
		const f = daily('F', 1);
		expect(setPinned(me, f, true)).toEqual({ was: [ids[0], ids[2], ids[3], ids[4], ids[1]], dropped: ids[0] });
		expect(pinsNow(me)).toEqual({ menu: [ids[2], ids[3], ids[4], f], over: [ids[1]], waiting: [] });
		// One in the menu pinned again stays where it is, and none leaves.
		expect(setPinned(me, ids[3], true).dropped).toBeNull();
		expect(getSettings(me).pinned).toEqual([ids[2], ids[3], ids[4], f, ids[1]]);
		// Pinned from its page, the one past the four takes a place, and the oldest in the menu leaves.
		expect(setPinned(me, ids[1], true).dropped).toBe(ids[2]);
		expect(pinsNow(me)).toEqual({ menu: [ids[3], ids[4], f, ids[1]], over: [], waiting: [] });
	});
});

describe('the first grouping', () => {
	it('keeps the members in no grouping where they are before another takes its place', async () => {
		await fresh();
		const first = getGroupings(me)[0].id;
		saveSettings(me, { groupings: [...getGroupings(me), { id: 'skills', name: 'Skills', one: 'skill', levels: [{ id: 1, name: 'main', weight: 1 }] }] });
		const loose = randomUUID();
		const placed = randomUUID();
		db.insert(tag).values([{ id: loose, accountId: me, name: 'core' }, { id: placed, accountId: me, name: 'listening', grouping: 'skills' }]).run();
		expect(keepInFirst(me, 'skills')).toBeNull();
		expect(keepInFirst(me, first)).toBe(1);
		const where = Object.fromEntries(db.select().from(tag).where(eq(tag.accountId, me)).all().map((t) => [t.name, t.grouping]));
		expect(where).toEqual({ core: first, listening: 'skills' });
	});
});
