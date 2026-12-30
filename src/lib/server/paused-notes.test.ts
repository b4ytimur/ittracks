// A note never goes with its day, whatever makes the day go: a pause, a plan that moved on, a routine that was away. And a
// day in a pause is never a miss, also when the habit's rule changes later or the day is of a routine. A routine's past day
// counts every habit that was in it then: one in the archive since, and one that has no log as the routine had no day.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { occurrence } from './db/schema';
import { createAccount } from './auth';
import { appActor, type Actor } from './core/actor';
import { buildDay, occurrenceFor } from './core/day';
import { logDone, logSkip, logUndo, logValue, writeLogNote } from './core/log';
import { startEarly, unstartEarly } from './day-plan';
import { archiveHabit } from './habit-actions';
import { addPause, removePause } from './pauses';
import { getHabitForm, saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { saveSettings } from './settings';
import { loadToday, settleAll, syncTree, userToday } from './today';
import { habitForm, taskForm, type ScheduleForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';

let me: string;
let actor: Actor;
let today: string;
let n = 0;
const d = (k: number) => addDays(today, k);
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();
const make = (schedule: (variantId: string) => ScheduleForm, more: Record<string, unknown> = {}, slots: unknown[] = []) => {
	const id = randomUUID();
	return saveHabit(me, null, habitForm.parse({ name: `Habit ${n++}`, direction: 'build', startDate: d(-6), variants: [{ id, name: 'Main', slots }], schedule: schedule(id), ...more }), today)!;
};
const daily = (variantId: string): ScheduleForm => ({ kind: 'interval', every: 1, start: d(-6), variantId });
const follow = (variantId: string): ScheduleForm => ({ kind: 'follow', variantId, on: null });
/** Trains a day, rests one, and waits when it is missed. */
const waits = (variantId: string): ScheduleForm => ({ kind: 'rotation', step: 'variant', order: [{ variantId, restDays: 1 }], onMiss: 'wait', weekdays: [], start: d(-6) });
const note = (habit: string, date: string, text = 'Shoulder hurts') => writeLogNote(actor, { habit, date, text, extra: true });
const pause = (habit: string | null, from: string, to: string) => {
	const p = addPause(me, habit, from, to, null, today);
	if ('error' in p) throw new Error(p.error);
	return p.id;
};

beforeAll(() => migrate(db, { migrationsFolder: './drizzle' }));
beforeEach(async () => {
	me = await createAccount(`paused-notes-${n++}`, 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	actor = appActor(me);
	today = userToday(me);
});

describe('a note', () => {
	it('stays when its missed day is paused, which is no miss any more, and is one again without the pause', () => {
		const id = make(daily);
		settleAll(me, today);
		note(id, d(-2));
		expect(rowOn(id, d(-2))).toMatchObject({ status: 'missed', notes: 'Shoulder hurts' });
		const p = pause(id, d(-3), d(-1));
		settleAll(me, today);
		expect(rowOn(id, d(-2))).toMatchObject({ status: 'due', extra: true, notes: 'Shoulder hurts' });
		expect([d(-3), d(-1)].map((date) => rowOn(id, date))).toEqual([undefined, undefined]);
		removePause(me, p, today);
		settleAll(me, today);
		expect(rowOn(id, d(-2))).toMatchObject({ status: 'missed', extra: false, notes: 'Shoulder hurts' });
	});

	it('stays on the day of a habit that follows a routine, when the routine is paused', () => {
		const routine = make(daily);
		const id = make(follow, { parentId: routine });
		settleAll(me, today);
		note(id, d(-2));
		pause(routine, d(-3), d(-1));
		settleAll(me, today);
		expect(rowOn(id, d(-2))).toMatchObject({ status: 'due', extra: true, notes: 'Shoulder hurts' });
	});

	it('on a day off of a routine says nothing about how it went, until something is logged on it', () => {
		const every = (days: number) => (variantId: string): ScheduleForm => ({ kind: 'interval', every: days, start: d(-6), variantId });
		const routine = make(every(2));
		const steps = [1, 2].map(() => make(daily, { parentId: routine }));
		settleAll(me, today);
		note(routine, d(-3));
		const left = { status: 'due', extra: true, rollup: null, notes: 'Shoulder hurts' };
		settleAll(me, today);
		expect(rowOn(routine, d(-3))).toMatchObject(left);
		logDone(actor, { habit: steps[0], date: d(-3) });
		settleAll(me, today);
		expect(rowOn(routine, d(-3))).toMatchObject(left);
		logDone(actor, { habit: steps[1], date: d(-3) });
		settleAll(me, today);
		expect(rowOn(routine, d(-3))).toMatchObject({ status: 'done', extra: true, notes: 'Shoulder hurts' });
	});

	it('keeps its day a miss when the habit, in the archive by then, is set to ignore days nobody logged', () => {
		const [here, shelved] = [make(daily), make(daily)];
		settleAll(me, today);
		for (const id of [here, shelved]) note(id, d(-2));
		archiveHabit(me, shelved, today);
		for (const id of [here, shelved]) saveHabit(me, id, { ...getHabitForm(me, id)!, unlogged: 'ignore' }, today);
		settleAll(me, today);
		for (const id of [here, shelved]) {
			expect(rowOn(id, d(-2))).toMatchObject({ status: 'missed', notes: 'Shoulder hurts' });
			expect(rowOn(id, d(-3))).toBeUndefined();
		}
	});

	it('taken away again leaves no miss where the habit ignores days nobody logged', () => {
		const [ignores, counts] = [make(daily, { unlogged: 'ignore' }), make(daily)];
		settleAll(me, today);
		for (const id of [ignores, counts]) note(id, d(-2));
		settleAll(me, today);
		for (const id of [ignores, counts]) expect(rowOn(id, d(-2))).toMatchObject({ status: 'missed', notes: 'Shoulder hurts' });
		expect(note(ignores, d(-2), '')).toMatchObject({ date: d(-2), status: 'none' });
		expect(note(counts, d(-2), '')).toMatchObject({ date: d(-2), status: 'missed' });
		expect(rowOn(ignores, d(-2))).toBeUndefined();
		expect(rowOn(counts, d(-2))).toMatchObject({ status: 'missed', extra: false, notes: null });
	});

	it('stays today when a past day moves the plan off today', () => {
		const id = make(waits);
		loadToday(me, today);
		note(id, today);
		logSkip(actor, { habit: id, date: d(-1), extra: true });
		loadToday(me, today);
		expect(rowOn(id, today)).toMatchObject({ status: 'due', notes: 'Shoulder hurts' });
	});

	it('keeps a day that was started early', () => {
		const id = make(waits);
		logSkip(actor, { habit: id, date: d(-1), extra: true });
		const variantId = rowOn(id, d(-1))!.variantId!;
		const early = () => startEarly(actor, id, variantId, today);
		expect(unstartEarly(actor, early())).toBe(true);
		early();
		note(id, today);
		expect(unstartEarly(actor, rowOn(id, today)!)).toBe(false);
		expect(rowOn(id, today)).toMatchObject({ notes: 'Shoulder hurts' });
	});
});

describe('a day in a pause', () => {
	/** Four glasses a day, one at the least. */
	const water = () => {
		const m = randomUUID();
		const taskId = saveTask(me, null, taskForm.parse({ name: `Water ${n++}`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Glasses', type: 'number', repeats: false }], parts: [] }))!;
		return make(daily, {}, [{ id: randomUUID(), taskId, fillRule: null, sets: null, targets: { [m]: 4 }, minTargets: { [m]: 1 } }]);
	};
	const drank = (id: string, date: string, value: number) => logValue(actor, { habit: id, date, value, mode: 'set', extra: true }).status;

	it('is no miss when what is logged on it falls short, before the pause or in it, and is one again without the pause', () => {
		const id = water();
		const of = () => [d(-3), d(-2), d(-1)].map((date) => rowOn(id, date)!.status);
		settleAll(me, today);
		expect(drank(id, d(-3), 0)).toBe('missed');
		logSkip(actor, { habit: id, date: d(-1) });
		expect(drank(id, d(-1), 0)).toBe('skipped');
		const p = pause(id, d(-3), d(-1));
		expect(drank(id, d(-2), 0)).toBe('skipped');
		expect(of()).toEqual(['skipped', 'skipped', 'skipped']);
		settleAll(me, today);
		expect(of()).toEqual(['skipped', 'skipped', 'skipped']);
		removePause(me, p, today);
		settleAll(me, today);
		// The last one somebody skipped.
		expect(of()).toEqual(['missed', 'missed', 'skipped']);
	});

	it('counts what is logged on it, also where it fell short first, and stays skipped once somebody skips it', () => {
		const id = water();
		const p = pause(id, d(-3), d(-1));
		for (const date of [d(-3), d(-2)]) expect(drank(id, date, 0)).toBe('skipped');
		expect(drank(id, d(-3), 2)).toBe('done');
		logSkip(actor, { habit: id, date: d(-2) });
		removePause(me, p, today);
		settleAll(me, today);
		expect([d(-3), d(-2), d(-1)].map((date) => rowOn(id, date)!.status)).toEqual(['done', 'skipped', 'missed']);
	});

	it('is no miss when the habit counts by another rule from now on', () => {
		const id = water();
		for (const date of [d(-4), d(-2)]) drank(id, date, 2);
		pause(id, d(-2), d(-1));
		settleAll(me, today);
		const of = () => [d(-4), d(-2)].map((date) => rowOn(id, date)!.status);
		expect(of()).toEqual(['done', 'done']);
		saveHabit(me, id, { ...getHabitForm(me, id)!, minimumCounts: false }, today);
		settleAll(me, today);
		expect(of()).toEqual(['missed', 'skipped']);
	});

	it('of a routine shows the same on every load, once a habit in it is done', () => {
		const routine = make(daily);
		const own = make(daily, { parentId: routine });
		const follows = make(follow, { parentId: routine });
		loadToday(me, today);
		logSkip(actor, { habit: own });
		pause(routine, today, d(3));
		const seen = [1, 2, 3].map(() => {
			loadToday(me, today);
			return [rowOn(routine, today)?.status, rowOn(follows, today)?.status];
		});
		// What follows a paused routine isn't due.
		expect(seen).toEqual([1, 2, 3].map(() => ['skipped', undefined]));
	});

	it('is no miss of a routine whose log is only opened', () => {
		const routine = make(daily);
		make(daily, { parentId: routine });
		pause(routine, d(-2), d(-1));
		settleAll(me, today);
		note(routine, d(-2), '');
		settleAll(me, today);
		expect(rowOn(routine, d(-2))).toBeUndefined();
		note(routine, d(-1));
		settleAll(me, today);
		expect(rowOn(routine, d(-1))).toMatchObject({ status: 'due', extra: true, notes: 'Shoulder hurts' });
	});
});

describe('a routine with a habit that went to the archive since', () => {
	it('is done, skipped and opened again whole on the days before', () => {
		const routine = make(daily);
		const [stays, goes] = [make(daily, { parentId: routine }), make(daily, { parentId: routine })];
		settleAll(me, today);
		archiveHabit(me, goes, today);
		const of = (date: string) => [routine, stays, goes].map((id) => rowOn(id, date)?.status);
		expect(logDone(actor, { habit: routine, date: d(-2) })).toMatchObject({ status: 'done' });
		expect(logSkip(actor, { habit: routine, date: d(-1) })).toMatchObject({ status: 'skipped' });
		expect([of(d(-2)), of(d(-1))]).toEqual([Array(3).fill('done'), Array(3).fill('skipped')]);
		logUndo(actor, { habit: routine, date: d(-2) });
		expect(of(d(-2))).toEqual(Array(3).fill('missed'));
		loadToday(me, today);
		expect(logDone(actor, { habit: routine })).toMatchObject({ status: 'done' });
		expect(of(today)).toEqual(['done', 'done', undefined]);
	});
});

describe('the day a routine had yesterday', () => {
	it('is judged once the habits in it are, whichever is looked at first', () => {
		const routine = make(daily, { unlogged: 'ignore' });
		const [own, follows] = [make(daily, { parentId: routine }), make(follow, { parentId: routine })];
		loadToday(me, today);
		logDone(actor, { habit: own });
		const of = () => [routine, own, follows].map((id) => rowOn(id, today)?.status);
		expect(of()).toEqual(['due', 'done', 'due']);
		// The next day begins with the routine's log, which was still open.
		syncTree(me, d(1));
		expect(of()).toEqual(['due', 'done', 'due']);
		settleAll(me, d(1));
		expect(of()).toEqual([undefined, 'done', undefined]);
	});
});

describe('a routine that ignores days nobody logged, opened by hand on one of them', () => {
	const build = () => {
		const routine = make(daily, { unlogged: 'ignore' });
		const [own, follows] = [make(daily, { parentId: routine }), make(follow, { parentId: routine })];
		settleAll(me, today);
		logDone(actor, { habit: own, date: d(-2) });
		return { routine, own, follows, of: () => [routine, own, follows].map((id) => rowOn(id, d(-2))?.status) };
	};
	/** As its log opens. */
	const open = (habit: string) => {
		occurrenceFor(actor, buildDay(actor, habit, d(-2)), { extra: true });
		syncTree(me, today);
	};

	it.each(['still in it', 'in the archive since'])('is not done by one of its two habits, also with the other %s', (where) => {
		const { routine, follows, of } = build();
		expect(of()).toEqual([undefined, 'done', undefined]);
		if (where !== 'still in it') archiveHabit(me, follows, today);
		open(routine);
		expect(of()).toEqual([undefined, 'done', undefined]);
		// Its own Done is for both.
		expect(logDone(actor, { habit: routine, date: d(-2), extra: true })).toMatchObject({ status: 'done' });
		expect(of()).toEqual(['done', 'done', 'done']);
		expect(rowOn(routine, d(-2))?.rollup).toEqual({ done: 2, total: 2 });
	});

	it('is done by it where the other ignores them too, or was paused', () => {
		for (const rest of [(id: string) => saveHabit(me, id, { ...getHabitForm(me, id)!, unlogged: 'ignore' }, today), (id: string) => pause(id, d(-3), d(-1))]) {
			const { routine, follows, of } = build();
			rest(follows);
			open(routine);
			expect(of()).toEqual(['done', 'done', undefined]);
		}
	});
});
