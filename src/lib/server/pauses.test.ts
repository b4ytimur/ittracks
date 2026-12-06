// A vacation changed where it stands: its dates or note move, and only the days it stops or starts covering count again,
// so ending one early never brings back the misses of the days already away. The app icon's menu says which habit left.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence } from './db/schema';
import { createAccount } from './auth';
import { getSettings, saveSettings, setPinned, setPins } from './settings';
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
	it('refuses a habit its quick log can’t log: one to break, or a group', async () => {
		await fresh();
		const [a, b, c] = ['A', 'B', 'C'].map((x) => daily(x, 1));
		db.update(habit).set({ direction: 'break', schedule: null }).where(eq(habit.id, b)).run();
		db.update(habit).set({ schedule: { kind: 'group', target: 1, minimum: null } }).where(eq(habit.id, c)).run();
		expect(setPins(me, [b, a, c]).now).toEqual([a]);
		expect(getSettings(me).pinned).toEqual([a]);
	});
});
