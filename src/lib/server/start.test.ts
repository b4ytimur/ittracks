import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { habit, metric, slot, task, variant } from './db/schema';
import { createAccount } from './auth';
import { startHabit, unstart, unstartNamed } from './start';
import { getSettings, getUnits, saveSettings } from './settings';
import { getHabitForm } from './repo/habits';
import { readHabit } from '#lib/say/read.ts';
import { STARTER_KINDS } from '#lib/units.ts';

let me: string;
let n = 0;
const today = '2026-11-25';
beforeAll(() => migrate(db, { migrationsFolder: './drizzle' }));
beforeEach(async () => {
	me = await createAccount(`start-${n++}`, 'correct horse battery');
});
const start = (text: string) => {
	const r = startHabit(me, readHabit(text, getUnits(me)), today);
	if ('error' in r) throw new Error(r.error);
	return r;
};

describe('a habit from its sentence', () => {
	it('takes anything, with no pack and no setting', () => {
		const r = start('3 ducks every day');
		const f = getHabitForm(me, r.habit)!;
		// Every day is every weekday, as the editor's How often says it.
		expect(f.schedule).toMatchObject({ kind: 'weekly' });
		expect(f.schedule?.kind === 'weekly' && Object.keys(f.schedule.days)).toEqual(['0', '1', '2', '3', '4', '5', '6']);
		expect(getHabitForm(me, start('water the plants every 3 days').habit)!.schedule).toMatchObject({ kind: 'interval', every: 3, start: today });
		const m = db.select().from(metric).where(eq(metric.taskId, r.task!)).get()!;
		expect([m.name, m.type, m.unit]).toEqual(['Ducks', 'count', 'ducks']);
		const s = db.select().from(slot).innerJoin(variant, eq(slot.variantId, variant.id)).where(eq(variant.habitId, r.habit)).get()!;
		expect(s.slot.targets).toEqual({ [m.id]: 3 });
	});
	it('a time is a duration, and a part of the day is made when it is first used', () => {
		expect(getSettings(me).ranges).toEqual([]);
		const r = start('meditate every morning 15 min');
		expect(db.select().from(metric).where(eq(metric.taskId, r.task!)).get()!.type).toBe('duration');
		expect(getSettings(me).ranges.map((x) => x.name)).toEqual(['Morning']);
		expect(getHabitForm(me, r.habit)!.cue.range).toBe('Morning');
		start('floss in the morning');
		expect(getSettings(me).ranges).toHaveLength(1);
	});
	it('a part whose hours are taken becomes a time', () => {
		saveSettings(me, { ranges: [{ name: 'Early', start: '04:00', end: '09:00' }] });
		const r = start('meditate in the morning');
		expect(getHabitForm(me, r.habit)!.cue).toMatchObject({ range: null, time: '05:00' });
		expect(getSettings(me).ranges).toHaveLength(1);
	});
	it('named days, times a week, and something to stop', () => {
		expect(Object.keys((getHabitForm(me, start('piano on Mon, Wed and Fri').habit)!.schedule as { days: object }).days)).toEqual(['0', '2', '4']);
		expect(getHabitForm(me, start('gym 3x a week').habit)!.schedule).toMatchObject({ kind: 'frequency', times: 3, period: 'week' });
		expect(getHabitForm(me, start('stop smoking').habit)).toMatchObject({ direction: 'break', name: 'Smoking' });
	});
	it('several times a day is a Slot for each, with the same Task and amount', () => {
		const plan = (r: ReturnType<typeof start>) => getHabitForm(me, r.habit)!.variants[0].slots.map((x) => [x.taskId === r.task, x.time, Object.values(x.targets)[0]]);
		const r = start('take 2 tablets of magnesium at 8:00 and 20:00');
		expect(getHabitForm(me, r.habit)!.cue.time).toBe('08:00');
		expect(plan(r)).toEqual([[true, null, 2], [true, '20:00', 2]]);
		// With nothing to fill in there is a Task to tick, by its name; its Undo takes that back too.
		const tick = start('eye drops 8am, 2pm and 8pm');
		expect(plan(tick)).toEqual([[true, null, undefined], [true, '14:00', undefined], [true, '20:00', undefined]]);
		expect(db.select().from(task).where(eq(task.id, tick.task!)).get()!.name).toBe('Eye drops');
		expect(unstart(me, tick.undo, today)).toBe(true);
		expect(db.select().from(task).where(eq(task.id, tick.task!)).get()!.deleteAfter).not.toBeNull();
	});
	it('a tracker asks once, whatever times come with it', () => {
		const r = startHabit(me, { ...readHabit('take iron at 8 and 20', getUnits(me)), track: true }, today);
		expect('error' in r || getHabitForm(me, r.habit)!.variants[0].slots.map((x) => x.time)).toEqual([null]);
	});
	it('its Undo takes the habit and its Task back, once', () => {
		const r = start('read 10 pages');
		expect(unstart(me, r.undo, today)).toBe(true);
		expect(db.select().from(habit).where(eq(habit.id, r.habit)).get()!.deleteAfter).not.toBeNull();
		expect(db.select().from(task).where(eq(task.id, r.task!)).get()!.deleteAfter).not.toBeNull();
		expect(unstart(me, r.undo, today)).toBe(false);
	});
	it('its Undo takes back the part of the day it made, unless another habit uses it by then', () => {
		const r = start('read every evening');
		expect(r.part).toEqual({ name: 'Evening', start: '17:00', end: '22:00' });
		expect(unstart(me, r.undo, today)).toBe(true);
		expect(getSettings(me).ranges).toEqual([]);
		const a = start('read every evening');
		const b = start('floss in the evening');
		expect(b.part).toBeNull();
		unstart(me, a.undo, today);
		expect(getSettings(me).ranges.map((x) => x.name)).toEqual(['Evening']);
	});
	it('a habit in the trash still counts as using the part, since it can be put back', () => {
		const a = start('read every evening');
		const b = start('floss in the evening');
		unstartNamed(me, b.habit, b.task, today);
		expect(unstart(me, a.undo, today)).toBe(true);
		expect(getSettings(me).ranges.map((x) => x.name)).toEqual(['Evening']);
	});
	it('the part that goes is the one the start noted, whatever a page sends', () => {
		saveSettings(me, { ranges: [{ name: 'Lunch', start: '12:00', end: '13:00' }] });
		const r = start('read 10 pages');
		expect(r.part).toBeNull();
		expect(unstart(me, r.undo, today)).toBe(true);
		expect(getSettings(me).ranges.map((x) => x.name)).toEqual(['Lunch']);
		// Another account's note does nothing here.
		const other = start('read every evening');
		expect(unstart(crypto.randomUUID(), other.undo, today)).toBe(false);
		expect(getSettings(me).ranges.map((x) => x.name)).toEqual(['Lunch', 'Evening']);
	});
	it('a part whose hours were changed since stays', () => {
		const r = start('read every evening');
		saveSettings(me, { ranges: [{ name: 'Evening', start: '18:00', end: '23:00' }] });
		unstart(me, r.undo, today);
		expect(getSettings(me).ranges).toEqual([{ name: 'Evening', start: '18:00', end: '23:00' }]);
	});
	it('a part that was there already is never taken back', () => {
		saveSettings(me, { ranges: [{ name: 'Evening', start: '18:00', end: '23:00' }] });
		const r = start('read every evening');
		expect(r.part).toBeNull();
		unstart(me, r.undo, today);
		expect(getSettings(me).ranges).toHaveLength(1);
	});
	it('something to keep track of is a tracker, with one field to log and no target', () => {
		const r = start('track my weight');
		const f = getHabitForm(me, r.habit)!;
		expect(f).toMatchObject({ name: 'Weight', direction: 'build', scoring: 'track' });
		const m = db.select().from(metric).where(eq(metric.taskId, r.task!)).get()!;
		// A new account has no weight units yet: the field is a plain number until it has.
		expect([m.name, m.type, m.unit]).toEqual(['Weight', 'number', null]);
		expect(f.variants[0].slots[0].targets).toEqual({});
		saveSettings(me, { units: STARTER_KINDS });
		const kg = db.select().from(metric).where(eq(metric.taskId, start('track my weight').task!)).get()!;
		expect([kg.name, kg.unit]).toEqual(['Weight', 'kg']);
		const sleep = db.select().from(metric).where(eq(metric.taskId, start('track hours slept').task!)).get()!;
		expect([sleep.name, sleep.type, sleep.unit]).toEqual(['Hours slept', 'duration', 'h']);
		const mood = db.select().from(metric).where(eq(metric.taskId, start('track my mood').task!)).get()!;
		expect([mood.name, mood.type, mood.unit]).toEqual(['Mood', 'number', null]);
	});
	it('a limit said with something to stop is its limit; minutes are Minutes, as on the Timed Task', () => {
		const r = start('no more than 3 drinks a week');
		const f = getHabitForm(me, r.habit)!;
		expect(f).toMatchObject({ name: 'Drinks', direction: 'break', limit: { max: 3, period: 'week', taper: null, start: today } });
		expect(getHabitForm(me, start('quit smoking').habit)!.limit).toBeNull();
		const m = db.select().from(metric).where(eq(metric.taskId, start('Duolingo 10 minutes a day').task!)).get()!;
		expect([m.name, m.type, m.unit]).toEqual(['Minutes', 'duration', 'min']);
	});
	it('a tracker keeps the days and the part of the day its line reads back; a number to reach makes a habit to do', () => {
		const r = start('track my mood every evening');
		const f = getHabitForm(me, r.habit)!;
		expect(f).toMatchObject({ scoring: 'track', schedule: { kind: 'weekly' } });
		expect(f.cue.range).toBe('Evening');
		expect(r.part?.name).toBe('Evening');
		const w = start('log 8 glasses of water');
		const g = getHabitForm(me, w.habit)!;
		expect(g.scoring).toBe('habit');
		const m = db.select().from(metric).where(eq(metric.taskId, w.task!)).get()!;
		expect(g.variants[0].slots[0].targets).toEqual({ [m.id]: 8 });
	});
	it('goes in the Area picked with it', async () => {
		const { addArea } = await import('./repo/areas');
		const area = addArea(me, 'Home')!.id;
		const r = startHabit(me, { ...readHabit('tidy 10 minutes', getUnits(me)), areaId: area }, today);
		if ('error' in r) throw new Error(r.error);
		expect(getHabitForm(me, r.habit)!.areaId).toBe(area);
	});
	it('refuses nothing said', () => {
		expect(startHabit(me, readHabit('', getUnits(me)), today)).toHaveProperty('error');
	});
});
