// The rest of swarm round 6 (MEDIUM and LOW), each as its tester hit it, against a real (in-memory) database.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, habit, occurrence } from './db/schema';
import { createAccount } from './auth';
import { getViews, saveSettings, saveViews } from './settings';
import { loadToday, settleAll, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, sameDayFor, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { startedEarlyOn } from './core/events';
import { startEarly, unstartEarly } from './day-plan';
import { kidsOn } from './rollup';
import { recapFor } from './stats';
import { unloggedOn } from './backfill';
import { money, value } from '#lib/stats/format.ts';
import { rollupText } from '#lib/engine/rollup.ts';
import { headlineText } from '#lib/engine/stats.ts';

let me: string;
let app: Actor;
let today: string;
const d = (n: number) => addDays(today, n);
const save = (f: unknown) => saveHabit(me, null, habitForm.parse(f), today)!;
const rowOn = (habitId: string, date: string) =>
	db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('round6rest', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

function daily(name: string, ago: number, more: Record<string, unknown> = {}) {
	const v = randomUUID();
	const start = d(-ago);
	return { id: save({ name, direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v }, ...more }), variant: v };
}

describe('Start early can be taken back (shiftworker)', () => {
	it('Not today removes the early day, so no turn is used up', () => {
		const { id, variant } = daily('Recovery', 3);
		const occ = startEarly(app, id, variant, today);
		expect(startedEarlyOn(me, id, today)).toBe(true);
		expect(unstartEarly(app, occ)).toBe(true);
		expect(rowOn(id, today)).toBeUndefined();
		expect(startedEarlyOn(me, id, today)).toBe(false);
	});
});

describe('The routine runner follows My order (Priya)', () => {
	it('lists the habits inside in the order of Today’s grips, not A to Z', () => {
		const r = daily('Bedtime', 3);
		const kids = ['Brush teeth', 'Bedtime story', 'Pyjamas'].map((n) => daily(n, 3, { parentId: r.id }).id);
		settleAll(me, today);
		loadToday(me, today);
		const v = getViews(me);
		saveViews(me, { ...v, today: { ...v.today, order: [kids[0], kids[2], kids[1]] } });
		expect(kidsOn(r.id, today).map((k) => k.habit.name)).toEqual(['Brush teeth', 'Pyjamas', 'Bedtime story']);
	});

	it('leaves the routine itself out of "Yesterday N habits were not logged"', () => {
		const names = unloggedOn(me, d(-1));
		expect(names).not.toContain('Bedtime');
		expect(names).toContain('Brush teeth');
	});
});

describe("The log's best where less is better (Sam, Ruth)", () => {
	it('is the lowest, a 0 included, without the unit twice', () => {
		const metricId = randomUUID();
		const taskId = saveTask(me, null, taskForm.parse({ name: 'Taper', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: metricId, name: 'Cigarettes', type: 'count', unit: 'cigarettes', repeats: false, better: 'less' }], parts: [] }))!;
		const v = randomUUID();
		const start = d(-5);
		const id = save({ name: 'Taper', direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId, fillRule: null, sets: null, targets: {} }] }], schedule: { kind: 'interval', every: 1, start, variantId: v } });
		settleAll(me, today);
		[3, 0, 2].forEach((n, i) => {
			const o = rowOn(id, d(-3 + i))!;
			db.insert(entry).values({ id: randomUUID(), occurrenceId: o.id, taskId, values: { [metricId]: n, _summary: true }, sortOrder: 0 }).run();
			db.update(occurrence).set({ status: 'done', finishedAt: new Date() }).where(eq(occurrence.id, o.id)).run();
		});
		const r = recapFor(me, [taskId], 'none', today)[taskId];
		expect(r.best).toBe('0 cigarettes');
		expect(db.select().from(habit).where(eq(habit.id, id)).get()).toBeTruthy();
	});
});

describe('Words and numbers', () => {
	it('writes % after the number and money with its sign in front (Mei, Kai, Sam)', () => {
		expect(value(94, '%', 'number')).toBe('94%');
		expect(money(0.6, '$')).toBe('$0.60');
		expect(money(129, '$')).toBe('$129');
		expect(money(3.5, 'EUR')).toBe('3.50 EUR');
	});

	it('says what a group needs when its rule asks fewer than all (Kai, Femi)', () => {
		expect(rollupText({ done: 0, total: 3 }, 2)).toBe('0 of 2 needed · 3 habits');
		expect(rollupText({ done: 1, total: 3 })).toBe('1 of 3 habits');
	});

	it('gives a habit done some times a week its number in the week headline (Ana)', () => {
		const s = { consistency: null, days: 0, week: 0, total: 0, lastDone: null };
		expect(headlineText('week', s, '', { perWeek: 5 })).toBe('0 of 5 done this week');
	});

	it('makes a level read off replace and an amount add up (Ruth, Noor, Mei)', () => {
		expect(sameDayFor({ name: 'Top (systolic)', unit: 'mmHg' })).toBe('replace');
		expect(sameDayFor({ name: 'RPE', unit: '' })).toBe('replace');
		expect(sameDayFor({ name: 'Retention', unit: '%' })).toBe('replace');
		expect(sameDayFor({ name: 'Glasses', unit: 'glasses' })).toBe('add');
		expect(sameDayFor({ name: 'Distance', unit: 'km' })).toBe('add');
	});
});
