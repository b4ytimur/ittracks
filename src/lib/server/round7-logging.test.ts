// Bugs in logging and Undo found by testing round 7, each as it was hit, against a real (in-memory) database and Today's
// own actions: an Undo puts a day back exactly as it was, one tap never lowers what is there, the level is the one the
// numbers reach, a day that comes back is open again, and a note is never thrown away.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, lt } from 'drizzle-orm';
import { db } from './db';
import { entry, habit, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { canRepeat, lastPlan, loadToday, raiseFor, rejudge, settleAll, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays, weekStart } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import { quickLog, quickParams } from './core/quick';
import { dayCounts } from './days';
import { addPause, removePause } from './pauses';
import { actions } from '../../routes/(app)/+page.server';

let me: string;
let app: Actor;
let today: string;
const d = (n: number) => addDays(today, n);
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Record<string, unknown>;
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();
const valuesOn = (habitId: string, date: string) => {
	const o = rowOn(habitId, date);
	return o ? db.select({ values: entry.values }).from(entry).where(eq(entry.occurrenceId, o.id)).orderBy(asc(entry.sortOrder)).all().map((e) => e.values) : [];
};
/** The day's status, its first number and its level. */
const at = (habitId: string, date: string) => {
	const o = rowOn(habitId, date);
	const n = valuesOn(habitId, date).flatMap((v) => Object.values(v).filter((x) => typeof x === 'number'))[0] ?? null;
	return [o?.status ?? null, n, o?.level ?? null];
};

type Answer = { did?: Record<string, unknown>; plus?: { occurrence: string; copy: string | null; value: number; done: boolean }; undone?: { copy: string } };
/** Post one of Today's actions, as the page does. */
async function post(name: string, fields: Record<string, string>) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const event = { request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, params: {}, cookies: { get: () => undefined } };
	return (await (actions[name] as unknown as (e: unknown) => Promise<unknown>)(event)) as Answer;
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('round7', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

/** A daily habit with one number, `goals` a day. */
function amount(name: string, goals: { target: number; min?: number; stretch?: number; less?: boolean }, more: Record<string, unknown> = {}, ago = 6) {
	const m = randomUUID();
	const taskId = saveTask(me, null, taskForm.parse({ name: `${name} task`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Glasses', type: 'count', repeats: false, better: goals.less ? 'less' : null }], parts: [] }))!;
	const v = randomUUID();
	const levels = goals.min || goals.stretch ? { levels: { enabled: true, minimum: '', target: '', stretch: '' } } : {};
	const slot = { id: randomUUID(), taskId, fillRule: null, sets: null, targets: { [m]: goals.target }, ...(goals.min ? { minTargets: { [m]: goals.min } } : {}), ...(goals.stretch ? { stretchTargets: { [m]: goals.stretch } } : {}) };
	const id = saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-ago), variants: [{ id: v, name: 'Main', slots: [slot] }], schedule: { kind: 'interval', every: 1, start: d(-ago), variantId: v }, ...levels, ...more }), today)!;
	loadToday(me, today);
	return id;
}
const occ = (habitId: string, date = today) => rowOn(habitId, date)!.id;

describe('Undo puts a day back exactly as it was', () => {
	it('after a one-tap Done over minutes already logged', async () => {
		const id = amount('Walk', { target: 10 });
		run('log_value', { habit: id, value: 3 });
		await post('quick', { occurrence: occ(id) });
		expect(at(id, today)).toEqual(['done', 10, null]);
		await post('undo', { occurrence: occ(id), clear: '1' });
		expect(at(id, today)).toEqual(['due', 3, null]);
	});

	it("after a +1 that finished the day, from the row or the band, and a step back to 0 leaves nothing", async () => {
		const id = amount('Water', { target: 2 });
		const first = await post('plus', { occurrence: occ(id) });
		await post('plus', { occurrence: occ(id) });
		expect(at(id, today)).toEqual(['done', 2, null]);
		await post('undo', { occurrence: occ(id) });
		expect(at(id, today)).toEqual(['due', 1, null]);
		await post('plus', { occurrence: occ(id), by: '-1', copy: first.plus!.copy! });
		expect(valuesOn(id, today)).toEqual([]);
		// Changed since: only the tap's own step comes off.
		const second = await post('plus', { occurrence: occ(id) });
		run('log_value', { habit: id, value: 4, mode: 'set' });
		await post('plus', { occurrence: occ(id), by: '-1', copy: second.plus!.copy! });
		expect(at(id, today)).toEqual(['done', 3, null]);
	});

	it('after a skip of a past day with values, which stay', async () => {
		const id = amount('Pages', { target: 20 }, { minimumCounts: false });
		run('log_value', { habit: id, date: d(-2), value: 5 });
		expect(at(id, d(-2))).toEqual(['missed', 5, null]);
		await post('skip', { occurrence: occ(id, d(-2)) });
		expect(rowOn(id, d(-2))!.status).toBe('skipped');
		await post('undo', { occurrence: occ(id, d(-2)) });
		expect(at(id, d(-2))).toEqual(['missed', 5, null]);
	});

	it('and of that Undo, with what the tap had logged', async () => {
		const id = amount('Tea', { target: 3 });
		await post('quick', { occurrence: occ(id) });
		const r = await post('undo', { occurrence: occ(id) });
		expect(valuesOn(id, today)).toEqual([]);
		await post('restore', r.undone!);
		expect(at(id, today)).toEqual(['done', 3, null]);
	});

	it('keeps a value logged since a one-tap Done', async () => {
		const id = amount('Juice', { target: 3 });
		await post('quick', { occurrence: occ(id) });
		run('log_value', { habit: id, value: 5, mode: 'set' });
		await post('undo', { occurrence: occ(id), clear: '1' });
		expect(at(id, today)).toEqual(['due', 5, null]);
	});
});

describe("a past day's number, put at a total in one go", () => {
	const put = (id: string, value: number | string, date = d(-1)) => post('amount', { occurrence: occ(id, date), value: String(value) });
	it('fills in a missed day with one change, and its Undo takes all of it back', async () => {
		const id = amount('Glasses of yesterday', { target: 6 });
		expect(at(id, d(-1))).toEqual(['missed', null, null]);
		const r = await put(id, 6);
		expect(r.plus).toMatchObject({ value: 6, done: true });
		expect(at(id, d(-1))).toEqual(['done', 6, null]);
		const undo = { occurrence: occ(id, d(-1)), copy: r.plus!.copy! };
		await post('amount', undo);
		expect(at(id, d(-1))).toEqual(['missed', null, null]);
		expect(valuesOn(id, d(-1))).toEqual([]);
		// Changed since: what is there now stays.
		const again = await put(id, 5);
		await put(id, 6);
		expect(await post('amount', { ...undo, copy: again.plus!.copy! })).toMatchObject({ status: 400 });
		expect(at(id, d(-1))).toEqual(['done', 6, null]);
	});
	it('judges the day by the number, up and down, at the level it reaches, and leaves nothing at 0', async () => {
		const id = amount('Walk of yesterday', { target: 30, min: 10 });
		await put(id, 12);
		expect(at(id, d(-1))).toEqual(['done', 12, 'minimum']);
		await put(id, 35);
		expect(at(id, d(-1)).slice(0, 2)).toEqual(['done', 35]);
		await put(id, 5);
		expect(at(id, d(-1)).slice(0, 2)).toEqual(['missed', 5]);
		await put(id, 0);
		expect([at(id, d(-1))[0], valuesOn(id, d(-1))]).toEqual(['missed', []]);
	});
	it('keeps none of a most: 0 is a day held to it, and over it is not', async () => {
		const id = amount('Coffee of yesterday', { target: 2, less: true });
		await put(id, 0);
		expect(at(id, d(-1)).slice(0, 2)).toEqual(['done', 0]);
		await put(id, 4);
		expect(at(id, d(-1)).slice(0, 2)).toEqual(['missed', 4]);
	});
	it('counts for the day it names, and says what is no number', async () => {
		const id = amount('Tea of two days ago', { target: 3 });
		await put(id, 3, d(-2));
		expect([at(id, d(-2))[0], at(id, d(-1))[0], at(id, today)[0]]).toEqual(['done', 'missed', 'due']);
		for (const bad of ['', 'six', '-1']) expect(await put(id, bad)).toMatchObject({ status: 400 });
	});
});

describe('one tap never lowers what is there', () => {
	it('a Minimum over more than the Minimum, and a Done over less than the most', async () => {
		const id = amount('Cardio', { target: 30, min: 15, stretch: 45 });
		run('log_value', { habit: id, value: 25 });
		await post('quick', { occurrence: occ(id), level: 'minimum' });
		expect(at(id, today)).toEqual(['done', 25, 'minimum']);
		const less = amount('Coffee', { target: 5, less: true });
		run('log_value', { habit: less, value: 3 });
		await post('quick', { occurrence: occ(less) });
		expect(at(less, today)).toEqual(['done', 3, null]);
	});
});

describe('the level is the one the numbers reach', () => {
	it('for a value from a tool or a link and for a +1, and moves with the next one', async () => {
		const id = amount('Glasses', { target: 8, min: 4, stretch: 10 });
		run('log_value', { habit: id, date: d(-3), value: 6 });
		run('log_value', { habit: id, date: d(-2), value: 12 });
		expect([at(id, d(-3)), at(id, d(-2))]).toEqual([['done', 6, 'minimum'], ['done', 12, 'stretch']]);
		run('log_value', { habit: id, value: 9 });
		expect(at(id, today)).toEqual(['done', 9, null]);
		await post('plus', { occurrence: occ(id) });
		expect(at(id, today)).toEqual(['done', 10, 'stretch']);
		await post('plus', { occurrence: occ(id), by: '-1' });
		expect(at(id, today)).toEqual(['done', 9, null]);
		// Corrected down from its target: open again, as a step back leaves it.
		run('log_value', { habit: id, value: 2, mode: 'set' });
		expect(at(id, today)[0]).toBe('due');
	});

	const strength = (name: string) => {
		const [kg, reps] = [randomUUID(), randomUUID()];
		const lift = (n: string) => saveTask(me, null, taskForm.parse({ name: `${name} ${n}`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: n === 'squat' ? kg : reps, name: 'Reps', type: 'count', repeats: true }], parts: [] }))!;
		const v = randomUUID();
		const slots = (['squat', 'row'] as const).map((n, i) => {
			const m = i ? reps : kg;
			return { id: randomUUID(), taskId: lift(n), fillRule: null, sets: 3, targets: { [m]: 8 }, minTargets: { [m]: 5 }, minSets: 1, stretchTargets: { [m]: 10 } };
		});
		const id = saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-6), levels: { enabled: true, minimum: '', target: '', stretch: '' }, progression: { after: 2, by: 1, unit: 'steps' }, variants: [{ id: v, name: 'Main', slots }], schedule: { kind: 'interval', every: 1, start: d(-6), variantId: v } }), today)!;
		const log = (date: string, squat: number[], row: number[]) => {
			run('log_task', { habit: id, date, task: `${name} squat`, sets: squat.map((n) => ({ Reps: n })), finish: 'no' });
			run('log_task', { habit: id, date, task: `${name} row`, sets: row.map((n) => ({ Reps: n })), finish: 'yes' });
		};
		return { id, log };
	};

	it('for a log of several Tasks: every set and number of the level, or a lower one', () => {
		const { id, log } = strength('Gym');
		log(d(-4), [8, 8, 8], [8, 9, 8]);
		log(d(-3), [10, 10, 10], [10, 10, 11]);
		log(d(-2), [8, 8, 7], [8, 8, 8]);
		log(d(-1), [3], [8]);
		expect([d(-4), d(-3), d(-2)].map((x) => rowOn(id, x)!.level)).toEqual([null, 'stretch', 'minimum']);
		// Short of every level it has the lowest, and is no hit toward raising the targets.
		expect(rowOn(id, d(-1))!.level).toBe('minimum');
		expect(raiseFor(db.select().from(habit).where(eq(habit.id, id)).get()!)).toBeNull();
	});

	it('and only days that met their targets suggest raising them', () => {
		const { id, log } = strength('Legs');
		log(d(-2), [8, 8, 8], [8, 8, 8]);
		log(d(-1), [8, 9, 8], [8, 8, 8]);
		expect(raiseFor(db.select().from(habit).where(eq(habit.id, id)).get()!)?.hits).toBe(2);
	});
});

describe('Same as last, and what a log starts from', () => {
	it("has nothing to copy on a Variant never logged, and knows the other one asked for something else", () => {
		const m = randomUUID();
		const taskId = saveTask(me, null, taskForm.parse({ name: 'Tablets', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Count', type: 'count', repeats: false }], parts: [] }))!;
		const [five, two] = [randomUUID(), randomUUID()];
		const v = (id: string, name: string, n: number) => ({ id, name, slots: [{ id: randomUUID(), taskId, fillRule: null, sets: null, targets: { [m]: n } }] });
		const phases = [
			{ id: randomUUID(), name: 'Five', length: 3, unit: 'day', schedule: { kind: 'interval', every: 1, start: d(-3), variantId: five } },
			{ id: randomUUID(), name: 'Two', length: null, unit: 'day', schedule: { kind: 'interval', every: 1, start: today, variantId: two } }
		];
		const id = saveHabit(me, null, habitForm.parse({ name: 'Taper', direction: 'build', startDate: d(-3), variants: [v(five, '5 a day', 5), v(two, '2 a day', 2)], schedule: { kind: 'phases', start: d(-3), phases } }), today);
		if (!id) throw new Error('not saved');
		loadToday(me, today);
		run('log_value', { habit: id, date: d(-1), value: 5 });
		const o = rowOn(id, today)!;
		expect(o.variantId).toBe(two);
		expect(canRepeat(id, o)).toBe(false);
		expect(lastPlan(taskId, o)).toEqual({ [m]: 5 });
		expect(canRepeat(id, rowOn(id, d(-1))!)).toBe(false);
	});
});

describe('a day that comes back', () => {
	it('is open again: what settling called missed, or done from a part, and nothing is left of the next day', () => {
		const id = amount('Stretch', { target: 5 });
		const part = amount('Read', { target: 20 });
		run('log_value', { habit: part, value: 4 });
		const tomorrow = d(1);
		// Opened after midnight, then "still Friday for you".
		loadToday(me, tomorrow);
		expect([at(id, today)[0], at(part, today)]).toEqual(['missed', ['done', 4, null]]);
		loadToday(me, today);
		expect([at(id, today)[0], at(part, today)]).toEqual(['due', ['due', 4, null]]);
		expect(rowOn(id, tomorrow)).toBeUndefined();
		// And it still ends as any day does.
		settleAll(me, tomorrow);
		expect([at(id, today)[0], at(part, today)[0]]).toEqual(['missed', 'done']);
		settleAll(me, today);
	});

	it('counts toward its Target again: the level its end gave it goes, and one that is only a name stays', () => {
		const id = amount('Laps', { target: 8, min: 4 });
		const named = amount('Hum', { target: 8 }, { levels: { enabled: true, minimum: 'A bit', target: '', stretch: '' } });
		run('log_value', { habit: id, value: 5 });
		run('log_value', { habit: named, value: 5 });
		db.update(occurrence).set({ level: 'minimum' }).where(eq(occurrence.id, occ(named))).run();
		settleAll(me, d(1));
		expect([at(id, today), at(named, today)]).toEqual([['done', 5, 'minimum'], ['done', 5, 'minimum']]);
		settleAll(me, today);
		expect([at(id, today), at(named, today)]).toEqual([['due', 5, null], ['due', 5, 'minimum']]);
		// One more is not the end of it: its Target is.
		run('log_value', { habit: id, value: 1 });
		expect(at(id, today)).toEqual(['due', 6, null]);
		run('log_value', { habit: id, value: 2 });
		expect(at(id, today)).toEqual(['done', 8, null]);
	});
});

describe('a log left open when its day ends', () => {
	it('has the level it reached, as one that was finished does', () => {
		const days: [number, string | null, string][] = [[5, 'minimum', 'done'], [8, null, 'done'], [12, 'stretch', 'done'], [2, null, 'missed']];
		const ids = days.map(([value], i) => {
			const id = amount(`Open ${i}`, { target: 8, min: 4, stretch: 12 });
			run('log_value', { habit: id, value });
			// As a log of several Tasks is before Finish: all of it there, and still open.
			db.update(occurrence).set({ status: 'due', finishedAt: null, level: null }).where(eq(occurrence.id, occ(id))).run();
			return id;
		});
		settleAll(me, d(1));
		expect(ids.map((id) => at(id, today))).toEqual(days.map(([value, level, status]) => [status, value, level]));
		settleAll(me, today);
	});

	it('is measured by what it holds, not by the level picked for it', () => {
		const id = amount('Picked', { target: 8, min: 4, stretch: 12 });
		run('log_value', { habit: id, value: 5 });
		db.update(occurrence).set({ level: 'stretch' }).where(eq(occurrence.id, occ(id))).run();
		settleAll(me, d(1));
		expect(at(id, today)).toEqual(['done', 5, 'minimum']);
		settleAll(me, today);
	});

	it('gets it too when the rule starts to count such days', () => {
		const id = amount('Rows', { target: 8, min: 4 }, { minimumCounts: false });
		run('log_value', { habit: id, date: d(-1), value: 5 });
		expect(at(id, d(-1))).toEqual(['missed', 5, null]);
		db.update(habit).set({ minimumCounts: true }).where(eq(habit.id, id)).run();
		rejudge(me, id, today);
		expect(at(id, d(-1))).toEqual(['done', 5, 'minimum']);
	});
});

describe('a note', () => {
	it('stays on a day of a weekly target nobody logged, which counts as nothing', () => {
		const v = randomUUID();
		const id = saveHabit(me, null, habitForm.parse({ name: 'Climb', direction: 'build', startDate: d(-1), variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'frequency', times: 1, period: 'week', variantId: v } }), d(-1))!;
		loadToday(me, d(-1));
		run('write_log_note', { habit: id, date: d(-1), text: 'Shoulder hurts' });
		settleAll(me, today);
		expect(rowOn(id, d(-1))).toMatchObject({ notes: 'Shoulder hurts', status: 'due', extra: true });
	});

	it('changes nothing about what counts as missed', () => {
		const variantId = randomUUID();
		const plans = {
			'three a week': { kind: 'frequency', times: 3, period: 'week', variantId },
			'a rotation that waits': { kind: 'rotation', step: 'variant', order: [{ variantId, restDays: 0 }], onMiss: 'wait', weekdays: [], start: d(-14) }
		};
		const sunday = addDays(weekStart(today), -1);
		for (const [name, schedule] of Object.entries(plans)) {
			const [plain, noted] = ['', ', noted'].map((x) => {
				const v = randomUUID();
				const own = JSON.parse(JSON.stringify(schedule).replaceAll(variantId, v));
				return saveHabit(me, null, habitForm.parse({ name: name + x, direction: 'build', startDate: d(-14), variants: [{ id: v, name: 'Main', slots: [] }], schedule: own }), today)!;
			});
			run('write_log_note', { habit: noted, date: sunday, text: 'Shoulder hurts' });
			settleAll(me, today);
			const days = (id: string) => db.select({ date: occurrence.date, status: occurrence.status }).from(occurrence).where(and(eq(occurrence.habitId, id), lt(occurrence.date, today))).orderBy(occurrence.date).all();
			expect(days(noted), name).toEqual(days(plain));
			expect(rowOn(noted, sunday), name).toMatchObject({ status: 'missed', notes: 'Shoulder hurts', extra: false });
		}
	});
});

describe('a quick-log link with an empty value', () => {
	it('logs nothing', () => {
		const id = amount('Sips', { target: 8 });
		run('log_value', { habit: id, date: d(-1), value: 8 });
		expect(() => quickLog(app, id, quickParams((k) => (k === 'value' ? '' : null)))).toThrow(/Say how much/);
		expect(valuesOn(id, today)).toEqual([]);
	});
});

describe('a deleted habit', () => {
	it('is counted nowhere until it is put back', () => {
		const id = amount('Old one', { target: 1 });
		run('log_value', { habit: id, date: d(-5), value: 1 });
		const before = dayCounts(me, d(-5), d(-5))[d(-5)];
		db.update(habit).set({ archived: true }).where(eq(habit.id, id)).run();
		expect(dayCounts(me, d(-5), d(-5))[d(-5)]).toEqual(before);
		db.update(habit).set({ deleteAfter: new Date(Date.now() + 1e7) }).where(eq(habit.id, id)).run();
		expect(dayCounts(me, d(-5), d(-5))[d(-5)]).toEqual([before[0] - 1, before[1] - 1]);
	});
});

describe('a removed vacation put back', () => {
	it('is the same one, so an older Undo still finds it', () => {
		const p = addPause(me, null, d(3), d(4), 'Away', today) as { id: string };
		removePause(me, p.id, today);
		expect(addPause(me, null, d(3), d(4), 'Away', today, p.id)).toEqual(p);
		// Taken: a new one gets its own.
		expect(addPause(me, null, d(6), d(7), null, today, p.id)).not.toEqual(p);
	});
});
