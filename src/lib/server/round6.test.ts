// The swarm round 6 bugs, each as its tester hit it, against a real (in-memory) database: a
// past day's +1 short of the target, Stats' target met where less is better, and a habit put
// inside a plain habit that was already done today.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, settleAll, syncTree, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { moveHabit } from './habit-actions';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import { plusOcc } from './core/log';
import { change, buildDay } from './core/day';
import { loadDataset } from './stats';
import { prepare, targetMetOfOcc } from '#lib/stats/engine.ts';

let me: string;
let app: Actor;
let today: string;
const d = (n: number) => addDays(today, n);

const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Record<string, unknown>;
const rowOn = (habitId: string, date: string) =>
	db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();
const statusOn = (habitId: string, date: string) => rowOn(habitId, date)?.status ?? null;
const save = (f: unknown) => saveHabit(me, null, habitForm.parse(f), today)!;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('round6', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

/** A daily habit with one number to reach (glasses of water), `target` a day. */
function amountHabit(name: string, target: number, ago = 6, more: Record<string, unknown> = {}) {
	const metricId = randomUUID();
	const taskId = saveTask(me, null, taskForm.parse({ name: `${name} glasses`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: metricId, name: 'Glasses', type: 'count', repeats: false }], parts: [] }))!;
	const v = randomUUID();
	const start = d(-ago);
	return save({ name, direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId, fillRule: null, sets: null, targets: { [metricId]: target } }] }], schedule: { kind: 'interval', every: 1, start, variantId: v }, ...more });
}

/** A plain daily habit (a Yes or no), started `ago` days back. */
function daily(name: string, ago: number) {
	const v = randomUUID();
	const start = d(-ago);
	return save({ name, direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v } });
}

/** +1 from Today with a date, as the page sends it. */
function plus(habitId: string, date: string, by: 1 | -1 = 1) {
	const occ = rowOn(habitId, date)!;
	return change(app, buildDay(app, habitId, date), () => plusOcc(app, occ, by));
}

describe("a past day's +1 that falls short (P0 1)", () => {
	it('counts on a habit where any log counts, as Finish with the same amount does', () => {
		const id = amountHabit('Water', 8);
		settleAll(me, today);
		expect(statusOn(id, d(-2))).toBe('missed');
		expect(plus(id, d(-2))).toMatchObject({ value: 1, done: true });
		expect(statusOn(id, d(-2))).toBe('done');
		// Settling again leaves it done.
		settleAll(me, today);
		expect(statusOn(id, d(-2))).toBe('done');
	});

	it('takes the day back to missed when −1 leaves nothing logged', () => {
		const id = amountHabit('Water back', 8);
		settleAll(me, today);
		plus(id, d(-3));
		expect(statusOn(id, d(-3))).toBe('done');
		expect(plus(id, d(-3), -1)).toMatchObject({ value: 0, done: false });
		expect(statusOn(id, d(-3))).toBe('missed');
	});

	it('stays missed when the habit counts only the full target, and is done once it reaches it', () => {
		const id = amountHabit('Water strict', 2, 6, { minimumCounts: false });
		settleAll(me, today);
		expect(plus(id, d(-2))).toMatchObject({ value: 1, done: false });
		expect(statusOn(id, d(-2))).toBe('missed');
		expect(plus(id, d(-2))).toMatchObject({ value: 2, done: true });
		expect(statusOn(id, d(-2))).toBe('done');
	});

	it('today still stays open while you count', () => {
		const id = amountHabit('Water today', 8);
		loadToday(me, today);
		expect(plus(id, today)).toMatchObject({ value: 1, done: false });
		expect(statusOn(id, today)).toBe('due');
	});
});

describe("Stats' target met where less is better (P0 2)", () => {
	it('counts reps at or under a most as hits, per set and once per log', () => {
		const rep = randomUUID();
		const km = randomUUID();
		const intervals = saveTask(me, null, taskForm.parse({ name: 'Intervals', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: rep, name: 'Rep time', type: 'duration', unit: 's', repeats: true, better: 'less' }], parts: [] }))!;
		const easy = saveTask(me, null, taskForm.parse({ name: 'Easy pace', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: km, name: 'Pace', type: 'number', repeats: false, better: 'less' }], parts: [] }))!;
		const v = randomUUID();
		const id = save({ name: 'Quality run', direction: 'build', startDate: d(-4), variants: [{ id: v, name: 'Intervals', slots: [{ id: randomUUID(), taskId: intervals, fillRule: null, sets: 3, targets: { [rep]: 110 } }] }], schedule: { kind: 'interval', every: 1, start: d(-4), variantId: v } });
		const w = randomUUID();
		const run2 = save({ name: 'Easy run', direction: 'build', startDate: d(-4), variants: [{ id: w, name: 'Easy', slots: [{ id: randomUUID(), taskId: easy, fillRule: null, sets: null, targets: { [km]: 6 } }] }], schedule: { kind: 'interval', every: 1, start: d(-4), variantId: w } });
		run('log_task', { habit: id, date: d(-3), task: 'Intervals', sets: [{ 'Rep time': 110 }, { 'Rep time': 108 }, { 'Rep time': 109 }], finish: 'yes' });
		run('log_task', { habit: id, date: d(-2), task: 'Intervals', sets: [{ 'Rep time': 112 }, { 'Rep time': 108 }, { 'Rep time': 115 }], finish: 'yes' });
		run('log_task', { habit: run2, date: d(-3), task: 'Easy pace', values: { Pace: 5.8 }, finish: 'yes' });
		run('log_task', { habit: run2, date: d(-2), task: 'Easy pace', values: { Pace: 6.4 }, finish: 'yes' });
		const P = prepare(loadDataset(me));
		const met = (h: string, date: string) => targetMetOfOcc(P.ds.occurrences.find((o) => o.id === rowOn(h, date)!.id)!, P);
		expect([met(id, d(-3)), met(id, d(-2))]).toEqual([1, 0]);
		expect(statusOn(run2, d(-3))).toBe('done');
		expect(met(run2, d(-3))).toBe(1);
	});
});

describe('a habit put inside a plain habit that was done today (P0 3)', () => {
	it("keeps the plain habit's Done: the habit going in counts there from tomorrow", () => {
		const parent = daily('Morning', 3);
		const kid = daily('Stretch', 3);
		loadToday(me, today);
		run('log_done', { habit: parent });
		expect(statusOn(parent, today)).toBe('done');
		expect(moveHabit(me, kid, parent, today)).toMatchObject({ parentId: parent });
		syncTree(me, today);
		expect(statusOn(parent, today)).toBe('done');
		// Taken out again the same day: still done.
		moveHabit(me, kid, null, today);
		syncTree(me, today);
		expect(statusOn(parent, today)).toBe('done');
	});

	it('a habit going into a routine that already holds habits counts there today', () => {
		const routine = daily('Evening', 3);
		const first = daily('Floss', 3);
		const second = daily('Read', 3);
		moveHabit(me, first, routine, today);
		loadToday(me, today);
		run('log_done', { habit: first });
		syncTree(me, today);
		expect(statusOn(routine, today)).toBe('done');
		moveHabit(me, second, routine, today);
		syncTree(me, today);
		expect(statusOn(routine, today)).toBe('due');
	});
});
