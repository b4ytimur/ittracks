// A past day on Today: loadToday with the day shown and the real today. It reads what was logged, plans nothing, and
// says when each log was done.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence } from './db/schema';
import { addTemplate } from './repo/templates';
import { galleryItem } from '#lib/gallery/index.ts';
import { hasLog } from './core/log';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, userToday } from './today';
import { saveHabit } from './repo/habits';
import { habitForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';

let me: string;
let app: Actor;
let today: string;
const d = (n: number) => addDays(today, n);
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();

/** A tick-off habit due every `every` days from `ago` days back. */
function habitEvery(name: string, every: number, ago: number): string {
	const v = randomUUID();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-ago), variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every, start: d(-ago), variantId: v } }), today)!;
}

/** Post one of Today's form actions; a redirect answers with where it goes. */
async function post(name: string, fields: Record<string, string>) {
	const { actions } = await import('../../routes/(app)/+page.server');
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	try {
		return await (actions[name] as (e: unknown) => unknown)({ request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, cookies: { get: () => undefined } });
	} catch (e) {
		if (e && typeof e === 'object' && 'location' in e) return { location: e.location };
		throw e;
	}
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('past-day', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = userToday(me);
});

describe('a past day on Today', () => {
	it('reads the day as it was: a miss open to log, a day off with nothing made, and what was set up later', () => {
		const read = habitEvery('Read', 1, 5);
		const stretch = habitEvery('Stretch', 2, 5); // due 5, 3 and 1 days back: 2 days back is a day off
		habitEvery('New', 1, 1);
		runAction(app, 'log_done', { habit: read, date: d(-3) });

		const day = loadToday(me, d(-2), today);
		expect(day.build.map((b) => [b.name, b.occurrence!.status])).toEqual([['Read', 'missed']]);
		// Nothing that only means something today: no Up next, no "don't miss twice", no Start early.
		expect(day.build[0]).toMatchObject({ upNext: false, atRisk: false, progression: null });
		expect(day.resting.map((b) => [b.name, b.earlyVariant, b.nextDue ?? null])).toEqual([['Stretch', null, null]]);
		expect(rowOn(stretch, d(-2))).toBeUndefined();
		expect(day.later.map((h) => h.name)).toEqual(['New']);
		// Today plans as it always did, and has no later list.
		expect(loadToday(me, today).later).toEqual([]);
	});

	it('says when a log was done: the time that day, or the later day it was logged on', () => {
		const walk = habitEvery('Walk', 1, 3);
		runAction(app, 'log_done', { habit: walk, date: d(-2) });
		runAction(app, 'log_done', { habit: walk, date: today });
		// Logged now for two days back: done on a later day than its own.
		expect(loadToday(me, d(-2), today).build.find((b) => b.name === 'Walk')!.occurrence!.doneAt?.date).toBe(today);
		const now = loadToday(me, today).build.find((b) => b.name === 'Walk')!.occurrence!.doneAt!;
		expect(now.date).toBe(today);
		expect(now.time).toMatch(/^\d{2}:\d{2}$/);
	});

	it('Log on a day nothing was due opens a log that stays there to fill in', async () => {
		const rest = habitEvery('Rest', 2, 5); // due 5, 3 and 1 days back: not 2
		const r = await post('open', { habit: rest, date: d(-2) });
		const row = rowOn(rest, d(-2));
		expect(row).toBeDefined();
		// The full log: made by hand, it has no reason to be short.
		expect(r).toEqual({ location: `/log/${row!.id}` });
	});

	it('Undo on a past day takes the log away, values too, so it is not judged done again', async () => {
		const r = addTemplate(me, galleryItem('drink-water')!.template, { today, answers: { glasses: 8 } });
		if ('error' in r) throw new Error(r.error);
		db.update(habit).set({ startDate: d(-5), settledThrough: null }).where(eq(habit.id, r.habitId)).run();
		runAction(app, 'log_value', { habit: r.habitId, date: d(-1), value: 8 });
		const done = rowOn(r.habitId, d(-1))!;
		expect(done.status).toBe('done');
		await post('undo', { occurrence: done.id });
		expect(rowOn(r.habitId, d(-1))?.status).not.toBe('done');
		expect(hasLog(done.id)).toBe(false);
	});
});
