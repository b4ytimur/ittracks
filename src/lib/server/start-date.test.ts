// A habit's start date can move after it was counted: the days that changes are counted again, and no others.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { db } from './db';
import { occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { settleAll, userToday } from './today';
import { getHabitForm, saveHabit } from './repo/habits';
import { habitForm } from '#lib/forms.ts';
import { addDays, weekStart } from '#lib/engine/dates.ts';

let me: string;
let today: string;
/** The Monday of the week before this one. */
let monday: string;

const make = (name: string, schedule: (variantId: string) => object, extra: object = {}) => {
	const id = randomUUID();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: monday, variants: [{ id, name: 'A', slots: [] }], schedule: schedule(id), ...extra }), today)!;
};
const edit = (id: string, change: object) => {
	saveHabit(me, id, habitForm.parse({ ...getHabitForm(me, id)!, ...change }), today);
	settleAll(me, today);
};
/** Its missed days last week, 0 for Monday. */
const missed = (id: string) => {
	settleAll(me, today);
	const rows = db.select().from(occurrence).where(eq(occurrence.habitId, id)).orderBy(asc(occurrence.date)).all();
	return [0, 1, 2, 3, 4, 5, 6].filter((n) => rows.some((o) => o.date === addDays(monday, n) && o.status === 'missed'));
};

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('startdate', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	monday = addDays(weekStart(today), -7);
});

it('a weekly target that starts later owes less in its first week', () => {
	const id = make('Climb', (variantId) => ({ kind: 'frequency', times: 3, period: 'week', variantId }));
	expect(missed(id)).toEqual([4, 5, 6]);
	edit(id, { startDate: addDays(monday, 3) });
	expect(missed(id)).toEqual([6]);
});

it('a routine that starts later takes the days of what follows it along', () => {
	const routine = make('Morning', (variantId) => ({ kind: 'interval', every: 1, start: monday, variantId }));
	const id = make('Meditate', (variantId) => ({ kind: 'follow', variantId, on: null }), { parentId: routine });
	expect(missed(id)).toEqual([0, 1, 2, 3, 4, 5, 6]);
	edit(routine, { startDate: addDays(monday, 3) });
	expect(missed(routine)).toEqual([3, 4, 5, 6]);
	expect(missed(id)).toEqual([3, 4, 5, 6]);
});

it('the misses of a week a routine ends short are those of what follows it too, settled day by day', () => {
	const routine = make('Evening', (variantId) => ({ kind: 'frequency', times: 2, period: 'week', variantId }));
	const id = make('Read a page', (variantId) => ({ kind: 'follow', variantId, on: null }), { parentId: routine });
	for (let n = 1; n < 7; n++) settleAll(me, addDays(monday, n));
	expect(missed(routine)).toEqual([5, 6]);
	expect(missed(id)).toEqual([5, 6]);
});

it('a plan that began after the habit did is kept as it was when it changes', () => {
	const from = addDays(monday, 3);
	const id = make('Read', (variantId) => ({ kind: 'interval', every: 1, start: from, variantId }));
	expect(missed(id)).toEqual([3, 4, 5, 6]);
	const schedule = getHabitForm(me, id)!.schedule as { variantId: string };
	edit(id, { schedule: { kind: 'interval', every: 2, start: today, variantId: schedule.variantId } });
	// Counted again from its first day, as for a habit whose misses were ignored for a while.
	edit(id, { unlogged: 'ignore' });
	edit(id, { unlogged: 'missed' });
	expect(missed(id)).toEqual([3, 4, 5, 6]);
});
