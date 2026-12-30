// A day to come, read before it begins: made as the app will make it, and nothing of it left behind.
import Database from 'better-sqlite3';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { addDays } from '#lib/engine/dates.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { createAccount } from './auth';
import { db, sqlite } from './db';
import { dataStands } from './db/unchanged';
import { habit, occurrence } from './db/schema';
import { appActor } from './core/actor';
import { runAction } from './core/actions';
import { occurrenceIdOf } from './ids';
import { KEEP, mayAsk, pagesToKeep } from './keeping';
import { asOn, readDays } from './rehearse';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { saveSettings } from './settings';
import { loadToday, userToday } from './today';

let me: string;
let today: string;
const d = (n: number) => addDays(today, n);
const ids: Record<string, string> = {};

function add(name: string, more: Record<string, unknown> = {}, names = ['Main'], slots: unknown[] = []) {
	const variants = names.map((n) => ({ id: randomUUID(), name: n, slots }));
	const make = (more.schedule as ((v: string[]) => unknown) | undefined) ?? ((v: string[]) => ({ kind: 'interval', every: 1, start: d(-5), variantId: v[0] }));
	return (ids[name] = saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-5), variants, ...more, schedule: make(variants.map((v) => v.id)) }), today)!);
}
/** Every row of every table, so nothing can be left behind unseen. */
const everything = () => {
	const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all() as string[];
	return JSON.stringify(tables.map((t) => [t, sqlite.prepare(`SELECT * FROM "${t}"`).all()]));
};
const rowsOn = (date: string) => asOn(me, today, date, () => loadToday(me, userToday(me)).build.map((b) => [b.name, b.occurrence?.status, b.occurrence?.variantName ?? null]));

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('rehearse', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '04:00' });
	today = userToday(me);
	const m = randomUUID();
	const water = saveTask(me, null, taskForm.parse({ name: 'Glasses', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Glasses', type: 'count', repeats: false }], parts: [] }))!;
	add('Read');
	add('Water', {}, ['Main'], [{ id: randomUUID(), taskId: water, fillRule: null, sets: null, targets: { [m]: 8 } }]);
	add('Lift', { schedule: (v: string[]) => ({ kind: 'rotation', step: 'variant', order: v.map((variantId) => ({ variantId, restDays: 0 })), onMiss: 'wait', weekdays: [], start: today }) }, ['Upper', 'Lower']);
	add('Every other day', { schedule: (v: string[]) => ({ kind: 'interval', every: 2, start: today, variantId: v[0] }) });
	add('Evening', { variants: [], schedule: () => ({ kind: 'group', target: null, minimum: null }) });
	add('Floss', { parentId: ids.Evening });
	loadToday(me, today);
	runAction(appActor(me), 'log_value', { habit: 'Water', value: 3 });
});

describe('a day to come', () => {
	it('has its own list, with what is due until then taken as done', () => {
		expect(rowsOn(d(1))).toEqual(expect.arrayContaining([['Read', 'due', 'Main'], ['Lift', 'due', 'Lower'], ['Floss', 'due', 'Main']]));
		expect(rowsOn(d(1)).map(([n]) => n)).not.toContain('Every other day');
		expect(rowsOn(d(2))).toEqual(expect.arrayContaining([['Lift', 'due', 'Upper'], ['Every other day', 'due', 'Main']]));
		// Three of eight glasses so far today: nobody knows yet that it stays at that.
		const streaks = asOn(me, today, d(1), () => loadToday(me, userToday(me)).build.filter((b) => b.name === 'Water' || b.name === 'Read').map((b) => b.atRisk));
		expect(streaks).toEqual([false, false]);
	});

	it('leaves everything as it was, also when reading it fails, and what is kept stays kept', () => {
		const [was, stood] = [everything(), dataStands()];
		readDays(me, today, d(3), (date) => loadToday(me, date));
		expect(() => asOn(me, today, d(1), () => { throw new Error('no'); })).toThrow('no');
		expect(() => asOn(me, today, d(1), () => Promise.resolve(1))).toThrow('at once');
		expect(everything()).toBe(was);
		expect(dataStands()).toBe(stood);
		expect(userToday(me)).toBe(today);
		runAction(appActor(me), 'log_value', { habit: 'Water', value: 1 });
		expect(dataStands()).not.toBe(stood);
	});
});

describe('the copy the days to come are read on', () => {
	it('is the same whichever day is asked for first, and however often', () => {
		const [one, two, three] = [rowsOn(d(1)), rowsOn(d(2)), rowsOn(d(3))];
		expect([rowsOn(d(3)), rowsOn(d(1)), rowsOn(d(1)), rowsOn(d(2))]).toEqual([three, one, one, two]);
	});

	it('is gone through once for all pages of its days', () => {
		const made = vi.spyOn(Database.prototype, 'serialize');
		for (const n of [1, 1, 2, 3, 3]) rowsOn(d(n));
		expect(made).toHaveBeenCalledTimes(1);
		made.mockRestore();
	});

	it('is made anew once something changed, and after a page that could not be read', () => {
		expect(rowsOn(d(1)).map(([n]) => n)).not.toContain('Stretch');
		add('Stretch');
		expect(rowsOn(d(1))).toContainEqual(['Stretch', 'due', 'Main']);
		const wrong = () =>
			asOn(me, today, d(1), () => {
				db.delete(habit).run();
				throw new Error('halfway');
			});
		expect(wrong).toThrow('halfway');
		expect(rowsOn(d(1))).toContainEqual(['Stretch', 'due', 'Main']);
		db.delete(habit).where(eq(habit.id, ids.Stretch)).run();
	});
});

describe('the pages a device keeps', () => {
	it('names each day’s list and logs by the ids they will have, then the pages to look things up in', () => {
		const pages = pagesToKeep(me, today);
		expect(pages[0]).toEqual({ address: '/', every: KEEP.every.today, plan: true });
		expect(pages.filter((p) => p.address === '/').map((p) => p.on)).toEqual([undefined, d(1), d(2), d(3)]);
		expect(pages).toContainEqual({ address: `/log/${occurrenceIdOf(ids.Read, d(3))}`, on: d(3), every: KEEP.every.ahead, plan: true });
		expect(pages).toContainEqual({ address: `/log/${occurrenceIdOf(ids['Every other day'], d(2))}`, on: d(2), every: KEEP.every.ahead, plan: true });
		const all = pages.map((p) => p.address);
		expect(all).not.toContain(`/log/${occurrenceIdOf(ids['Every other day'], d(1))}`);
		expect(all).not.toContain(`/log/${occurrenceIdOf(ids.Evening, today)}`);
		expect(all).toContain(`/habits/${ids.Read}/stats`);
		expect(new Set(pages.map((p) => `${p.address} ${p.on}`)).size).toBe(pages.length);
		expect(db.select().from(occurrence).where(and(eq(occurrence.habitId, ids.Read), eq(occurrence.date, d(1)))).all()).toEqual([]);
	});
	it('leaves out habits it is told to, and archived ones', () => {
		expect(pagesToKeep(me, today, new Set([ids.Read])).some((p) => p.address.includes(ids.Read) || p.address.includes(occurrenceIdOf(ids.Read, today)))).toBe(false);
		db.update(habit).set({ archived: true }).where(eq(habit.id, ids.Read)).run();
		expect(pagesToKeep(me, today).some((p) => p.address.includes(ids.Read))).toBe(false);
	});
	it('draws no day but those', () => {
		expect([d(-1), today, d(1), d(KEEP.days), d(KEEP.days + 1), 'tomorrow', ''].map((on) => mayAsk(on, today))).toEqual([false, false, true, true, false, false, false]);
	});
});
