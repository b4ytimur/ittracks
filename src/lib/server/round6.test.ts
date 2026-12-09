// The swarm round 6 bugs, each as its tester hit it, against a real (in-memory) database: a
// past day's +1 short of the target, Stats' target met where less is better, and a habit put
// inside a plain habit that was already done today.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, occurrence } from './db/schema';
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
import { doneOcc, plusOcc, reopenOcc } from './core/log';
import { levelReached } from './progress';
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

/** A Task with one field per set (Weight, kg). */
function lift(name: string) {
	const w = randomUUID();
	const id = saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: w, name: 'Weight', type: 'number', unit: 'kg', repeats: true }], parts: [] }))!;
	return { id, w };
}
const entriesOf = (occId: string) => db.select().from(entry).where(eq(entry.occurrenceId, occId)).all();
const valuesOf = (occId: string, taskId: string, metricId: string) => entriesOf(occId).filter((e) => e.taskId === taskId).map((e) => (e.values as Record<string, unknown>)[metricId]);

describe('logging writes only numbers that were done (HIGH 2)', () => {
	it('Minimum logs the Minimum numbers, and nothing for a Task with none', () => {
		const bench = lift('R6 bench');
		const row = lift('R6 row');
		const v = randomUUID();
		const id = save({
			name: 'R6 gym',
			direction: 'build',
			startDate: d(-5),
			levels: { enabled: true, minimum: '', target: '', stretch: '' },
			variants: [{ id: v, name: 'Upper', slots: [
				{ id: randomUUID(), taskId: bench.id, fillRule: null, sets: 3, targets: { [bench.w]: 80 }, minTargets: { [bench.w]: 70 } },
				{ id: randomUUID(), taskId: row.id, fillRule: null, sets: 3, targets: { [row.w]: 70 } }
			] }],
			schedule: { kind: 'interval', every: 1, start: d(-5), variantId: v }
		});
		settleAll(me, today);
		run('log_done', { habit: id, date: d(-2), how: 'targets', level: 'minimum' });
		const occ = rowOn(id, d(-2))!;
		expect(occ.level).toBe('minimum');
		expect(valuesOf(occ.id, bench.id, bench.w)).toEqual([70, 70, 70]);
		expect(valuesOf(occ.id, row.id, row.w)).toEqual([]);
	});

	it("takes a Minimum set after a missed day's plan was kept from the Slot as it is now", async () => {
		const bench = lift('R6 bench 2');
		const v = randomUUID();
		const slotId = randomUUID();
		const form = (min: Record<string, number>) => ({
			name: 'R6 gym 2',
			direction: 'build',
			startDate: d(-5),
			levels: { enabled: true, minimum: '', target: '', stretch: '' },
			variants: [{ id: v, name: 'Upper', slots: [{ id: slotId, taskId: bench.id, fillRule: null, sets: 2, targets: { [bench.w]: 80 }, minTargets: min, stretchTargets: {} }] }],
			schedule: { kind: 'interval', every: 1, start: d(-5), variantId: v }
		});
		const id = save(form({}));
		settleAll(me, today);
		expect(statusOn(id, d(-3))).toBe('missed');
		const { getHabitForm } = await import('./repo/habits');
		saveHabit(me, id, { ...getHabitForm(me, id)!, variants: habitForm.parse(form({ [bench.w]: 70 })).variants }, today);
		run('log_done', { habit: id, date: d(-3), how: 'targets', level: 'minimum' });
		expect(valuesOf(rowOn(id, d(-3))!.id, bench.id, bench.w)).toEqual([70, 70]);
	});

	it("Fill the rest copies numbers, never a tick, and its Undo takes back only what it filled", () => {
		const bench = lift('R6 bench 3');
		const row = lift('R6 row 3');
		const evening = saveTask(me, null, taskForm.parse({ name: 'R6 evening dose', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;
		const v = randomUUID();
		const id = save({
			name: 'R6 fill',
			direction: 'build',
			startDate: d(-3),
			variants: [{ id: v, name: 'Main', slots: [
				{ id: randomUUID(), taskId: bench.id, fillRule: null, sets: 1 },
				{ id: randomUUID(), taskId: row.id, fillRule: null, sets: 1 },
				{ id: randomUUID(), taskId: evening, fillRule: null, sets: null }
			] }],
			schedule: { kind: 'interval', every: 1, start: d(-3), variantId: v }
		});
		run('log_task', { habit: id, date: d(-1), task: 'R6 bench 3', sets: [{ Weight: 60 }] });
		run('log_task', { habit: id, date: d(-1), task: 'R6 row 3', sets: [{ Weight: 50 }] });
		run('log_task', { habit: id, date: d(-1), task: 'R6 evening dose', finish: 'yes' });
		expect(entriesOf(rowOn(id, d(-1))!.id).filter((e) => e.taskId === evening).length).toBe(1);
		loadToday(me, today);
		run('log_task', { habit: id, task: 'R6 bench 3', sets: [{ Weight: 62.5 }] });
		const occ = rowOn(id, today)!;
		const before = entriesOf(occ.id).length;
		doneOcc(app, rowOn(id, today)!, 'same', null);
		expect(valuesOf(occ.id, row.id, row.w)).toEqual([50]);
		expect(entriesOf(occ.id).filter((e) => e.taskId === evening)).toEqual([]);
		reopenOcc(app, rowOn(id, today)!, false);
		expect(entriesOf(occ.id).length).toBe(before);
		expect(valuesOf(occ.id, bench.id, bench.w)).toEqual([62.5]);
	});

	it("a new phase's first Same as last takes its own targets, not the old phase's numbers", () => {
		const bench = lift('R6 bench 4');
		const intro = randomUUID();
		const build = randomUUID();
		const id = save({
			name: 'R6 phases',
			direction: 'build',
			startDate: d(-3),
			variants: [
				{ id: intro, name: 'Intro', slots: [{ id: randomUUID(), taskId: bench.id, fillRule: null, sets: 2, targets: { [bench.w]: 50 } }] },
				{ id: build, name: 'Build', slots: [{ id: randomUUID(), taskId: bench.id, fillRule: null, sets: 2, targets: { [bench.w]: 60 } }] }
			],
			schedule: { kind: 'interval', every: 1, start: d(-3), variantId: build }
		});
		run('log_task', { habit: id, date: d(-1), task: 'R6 bench 4', sets: [{ Weight: 50 }, { Weight: 47.5 }], finish: 'yes' });
		db.update(occurrence).set({ variantId: intro }).where(eq(occurrence.id, rowOn(id, d(-1))!.id)).run();
		loadToday(me, today);
		doneOcc(app, rowOn(id, today)!, 'same', null);
		expect(valuesOf(rowOn(id, today)!.id, bench.id, bench.w)).toEqual([60, 60]);
	});

	it('a typed number decides the level: at the Minimum, the Target or the Stretch', () => {
		const minutes = randomUUID();
		const drawing = saveTask(me, null, taskForm.parse({ name: 'R6 drawing', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: minutes, name: 'Minutes', type: 'duration', repeats: false }], parts: [] }))!;
		const v = randomUUID();
		const id = save({
			name: 'R6 draw',
			direction: 'build',
			startDate: d(-6),
			levels: { enabled: true, minimum: '', target: '', stretch: '' },
			variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId: drawing, fillRule: null, sets: null, targets: { [minutes]: 15 }, minTargets: { [minutes]: 5 }, stretchTargets: { [minutes]: 30 } }] }],
			schedule: { kind: 'interval', every: 1, start: d(-6), variantId: v }
		});
		const at = (ago: number, n: number) => {
			run('log_value', { habit: id, date: d(ago), value: n, field: 'Minutes', finish: 'no' });
			return levelReached(rowOn(id, d(ago))!.id);
		};
		expect([at(-5, 5), at(-4, 10), at(-3, 15), at(-2, 45), at(-1, 3)]).toEqual(['minimum', 'minimum', 'target', 'stretch', undefined]);
	});
});

describe('Insights and the stats tools count only days with a log (HIGH 4)', () => {
	it("count a break habit's clean days before its first slip and after its last as 0", () => {
		const v = randomUUID();
		const start = d(-10);
		const id = save({ name: 'Smoke', direction: 'break', startDate: start, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v } });
		run('log_slip', { habit: id, date: d(-6), count: 2 });
		run('log_slip', { habit: id, date: d(-4), count: 1 });
		const r = run('stats_describe', { measure: { source: 'slips', habits: [id] }, from: d(-10), to: today, bucket: 'day' }) as { n: number; descriptives: { mean: number }; dataFrom: string; dataTo: string };
		// Every finished day since it started: 10 days, 3 slips. Today isn't over, so it isn't a clean day yet.
		expect(r.n).toBe(10);
		expect(r.descriptives.mean).toBeCloseTo(0.3);
		expect([r.dataFrom, r.dataTo]).toEqual([d(-10), d(-1)]);
	});

	it('leave skipped and missed days out of a field, instead of counting them as 0', () => {
		const id = amountHabit('Listening', 30, 6);
		for (const n of [-5, -3, -1]) run('log_task', { habit: id, date: d(n), task: 'Listening glasses', values: { Glasses: 30 }, finish: 'yes' });
		run('log_skip', { habit: id, date: d(-4) });
		settleAll(me, today);
		expect(statusOn(id, d(-2))).toBe('missed');
		const r = run('stats_describe', { measure: { source: 'field', habits: [id], fields: ['Glasses'], task: 'Listening glasses' }, from: d(-6), to: today, bucket: 'day' }) as { n: number; descriptives: { mean: number }; dataFrom: string };
		expect(r.n).toBe(3);
		expect(r.descriptives.mean).toBe(30);
		expect(r.dataFrom).toBe(d(-5));
		// Paired with itself, only the three logged days pair up.
		const c = run('correlate', { a: { source: 'field', habits: [id], fields: ['Glasses'], task: 'Listening glasses' }, b: { source: 'outcomes', habits: [id] }, from: d(-6), to: today }) as { result: { n: number } };
		expect(c.result.n).toBe(3);
	});
});

describe('a group picked in Stats reads what the habits inside it log (HIGH 12)', () => {
	it('sums the fields of the habits inside, in series as on the board', () => {
		const group = save({ name: 'Languages', direction: 'build', startDate: d(-6), variants: [], schedule: { kind: 'group', minimum: null, target: null } });
		const es = amountHabit('Spanish', 30, 6, { parentId: group });
		const ja = amountHabit('Japanese', 30, 6, { parentId: group });
		run('log_task', { habit: es, date: d(-2), task: 'Spanish glasses', values: { Glasses: 20 }, finish: 'yes' });
		run('log_task', { habit: ja, date: d(-1), task: 'Japanese glasses', values: { Glasses: 15 }, finish: 'yes' });
		const r = run('series', { source: 'field', habits: [group], fields: ['Glasses'], from: d(-6), to: today, bucket: 'day' }) as { total: number };
		expect(r.total).toBe(35);
		const one = run('series', { source: 'field', habits: [es], fields: ['Glasses'], from: d(-6), to: today, bucket: 'day' }) as { total: number };
		expect(one.total).toBe(20);
	});
});
