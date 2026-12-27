// A limit that allows any only on some days, or at some hours: what Today, the chain and Stats make of what was logged,
// and how it is set by the editor's line, an AI's setup and a template.
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { habit } from './db/schema';
import { createAccount } from './auth';
import { getHabitForm, saveHabit } from './repo/habits';
import { currentForm, habitPatch, patchHabit } from './habit-patch';
import { restoreSnapshot } from './snapshot';
import { chainOf } from './chain';
import { ownedHabit } from './owned';
import { saveSettings } from './settings';
import { shareFile } from './share';
import { loadToday, userToday } from './today';
import { statsContext } from './stats';
import { appActor } from './core/actor';
import { runAction } from './core/actions';
import { addSlip } from './core/log';
import { habitForm } from '#lib/forms.ts';
import { fromTemplate, templateFile } from '#lib/template.ts';
import { addDays, weekStart } from '#lib/engine/dates.ts';

let me: string;
let n = 0;
let today: string;
/** Last week's Friday and Saturday: over, whatever day it is now. */
let fri: string;
let sat: string;
beforeAll(() => migrate(db, { migrationsFolder: './drizzle' }));
beforeEach(async () => {
	me = await createAccount(`limit-times-${n++}`, 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '04:00' });
	today = userToday(me);
	fri = addDays(weekStart(today), -3);
	sat = addDays(fri, 1);
});
const WEEKENDS = { max: 3, period: 'day', taper: null, days: [5, 6], hours: { from: null, to: '22:00' } };
const made = (limit: object, start = addDays(weekStart(today), -14)) =>
	saveHabit(me, null, habitForm.parse({ name: 'Drinks', direction: 'break', startDate: start, variants: [], schedule: null, limit: { ...limit, start } }), start)!;
const drink = (id: string, date: string, time: string, count = 1) => addSlip(appActor(me), { habit: id, date, time, count });
const row = (id: string, date: string) => loadToday(me, date, today).breaking.find((b) => b.habitId === id)!;

it('Today says when any are allowed, and what was not kept', () => {
	const id = made(WEEKENDS);
	expect(row(id, fri).limit).toMatchObject({ used: 0, max: 0, closed: true, hours: null, broken: null, next: null });
	expect(row(id, sat).limit).toMatchObject({ used: 0, max: 3, closed: false, hours: { from: null, to: '22:00' }, broken: null });
	const before = row(id, sat).days;
	drink(id, sat, '20:00', 2);
	expect(row(id, sat)).toMatchObject({ days: before, limit: { used: 2, broken: null } });
	// Half past midnight is still Saturday when the day starts at 4.
	drink(id, sat, '00:30');
	expect(row(id, sat)).toMatchObject({ days: 0, limit: { used: 3, broken: 'hours' } });
	drink(id, sat, '21:00');
	expect(row(id, sat).limit).toMatchObject({ used: 4, broken: 'max' });
	drink(id, fri, '20:00');
	expect(row(id, fri)).toMatchObject({ days: 0, limit: { used: 1, max: 0, broken: 'days' } });
});

it('the chain and Stats mark the same days', () => {
	const id = made(WEEKENDS);
	drink(id, fri, '20:00');
	drink(id, sat, '20:00');
	drink(id, addDays(sat, 1), '23:00');
	const mark = Object.fromEntries(chainOf(me, ownedHabit(me, id)!, 4, today).days.map((d) => [d.date, d.mark]));
	expect([mark[fri], mark[sat], mark[addDays(sat, 1)]]).toEqual(['slip', 'within', 'slip']);
	expect(statsContext(me).P.ds.dayStart).toBe('04:00');
});

it('a change of its days starts today, and its Undo puts back what it was', () => {
	const id = made({ max: 3, period: 'day', taper: null });
	drink(id, fri, '20:00');
	const was = currentForm(me, id)!.limit;
	const r = patchHabit(me, id, habitPatch.parse({ set: { limit: { ...was, days: [5, 6] } }, was: { limit: was }, keep: true }), today) as { undo: string };
	expect(currentForm(me, id)!.limit).toMatchObject({ max: 3, days: [5, 6], hours: null });
	// The Friday before had no such rule.
	expect(row(id, fri).limit).toMatchObject({ closed: false, broken: null });
	expect(db.select({ l: habit.limit }).from(habit).where(eq(habit.id, id)).get()!.l!.earlier).toHaveLength(1);
	expect(restoreSnapshot(me, r.undo)).toBe(true);
	expect(currentForm(me, id)!.limit).toEqual(was);
});

it('no day at all, or hours with no time, is refused by what it is', () => {
	const id = made(WEEKENDS);
	const was = currentForm(me, id)!.limit!;
	const save = (limit: object) => patchHabit(me, id, habitPatch.parse({ set: { limit: { ...was, ...limit } }, was: { limit: was } }), today);
	expect(JSON.stringify(save({ days: [] }))).toContain('Pick at least one day');
	expect(JSON.stringify(save({ hours: { from: null, to: null } }))).toContain('Say from when');
	expect(currentForm(me, id)!.limit).toEqual(was);
});

it('an AI sets it up by leaving out what it does not need, and a template takes it along', () => {
	const changes = [{ op: 'add_habit', habit: { name: 'Drinks', direction: 'break', limit: { max: 3, period: 'day', days: [5, 6], hours: { to: '22:00' } } } }];
	const p = runAction(appActor(me), 'setup', { changes }) as { after: { habits: object[] } };
	expect(p.after.habits[0]).toMatchObject({ settings: { limit: { max: 3, days: [5, 6], hours: { from: null, to: '22:00' } } } });
	runAction(appActor(me), 'setup', { changes, apply: true });
	const id = db.select().from(habit).where(eq(habit.accountId, me)).get()!.id;
	expect(getHabitForm(me, id)!.limit).toMatchObject(WEEKENDS);
	expect(() => runAction(appActor(me), 'setup', { changes: [{ op: 'edit_habit', habit: 'Drinks', set: { limit: { max: 3, period: 'day', hours: { to: '10pm' } } } }] })).toThrow(/time like/);

	const file = templateFile.parse(JSON.parse(JSON.stringify(shareFile(me, id))));
	expect(file.habit.limit).toEqual({ max: 3, period: 'day', taper: null, days: [5, 6], hours: { from: null, to: '22:00' } });
	// One from before has neither.
	const { days: _, hours: __, ...plain } = file.habit.limit!;
	const old = templateFile.parse({ ...file, version: 18, habit: { ...file.habit, limit: plain } });
	expect(fromTemplate(old, today).habit.limit).toMatchObject({ max: 3, days: null, hours: null });
});
