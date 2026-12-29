// The turn of the day in a routine whose untouched days are no misses: it ignores them, or its plan carries over to the
// next day. A day in which something was done or skipped is judged by that first, and only then goes if it wasn't enough.
// So is one it was logged on though its plan had nothing.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, settleAll, userToday } from './today';
import { saveHabit } from './repo/habits';
import { habitForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import { buildDay, occurrenceFor } from './core/day';
import { load } from '../../routes/(app)/log/[id]/+page.server';

let me: string;
let app: Actor;
let today: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('overnight', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

const DAILY = { kind: 'interval', every: 1 };
const WEEKLY = { kind: 'frequency', period: 'week', times: 2 };
function habitOf(name: string, schedule: object, more: Record<string, unknown> = {}): string {
	const v = randomUUID();
	const plan = { start: today, variantId: v, ...schedule };
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: [] }], schedule: plan, ...more }), today)!;
}
const day = (habitId: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, today))).get();
const overnight = () => settleAll(me, addDays(today, 1));

describe.each([
	// A note is something logged, so with one the day counts.
	['ignores unlogged days', DAILY, { unlogged: 'ignore' }, { status: 'missed', extra: false, rollup: { done: 1, total: 2 } }],
	// Its misses are counted by the week, with a note or without.
	['is due twice a week', WEEKLY, {}, { status: 'due', extra: true, rollup: null }]
])('a routine that %s', (what, schedule, more, noted) => {
	const made = (inside: object[]) => {
		const routine = habitOf(`Morning, ${what}`, schedule, more);
		const kids = inside.map((s, i) => habitOf(`Step ${i}`, s, { parentId: routine }));
		loadToday(me, today);
		return { routine, kids };
	};
	const log = (action: 'log_done' | 'log_skip', habit: string) => void runAction(app, action, { habit });

	it('keeps a day on which all that was due in it was done', () => {
		const { routine, kids } = made([DAILY, WEEKLY]);
		log('log_done', kids[0]);
		overnight();
		// The one that is due twice a week had no day of its own then.
		expect(day(kids[1])).toBeUndefined();
		expect(day(routine)).toMatchObject({ status: 'done', rollup: { done: 1, total: 1 } });
	});

	it('has no day where not enough was done, and none where nothing was', () => {
		const [some, nothing] = [made([DAILY, DAILY]), made([DAILY, DAILY])];
		log('log_done', some.kids[0]);
		overnight();
		expect(day(some.routine)).toBeUndefined();
		expect(day(some.kids[0])?.status).toBe('done');
		expect(day(nothing.routine)).toBeUndefined();
	});

	it('keeps a day with a note on it, also where not enough was done', () => {
		const { routine, kids } = made([DAILY, DAILY]);
		db.update(occurrence).set({ notes: 'Overslept' }).where(eq(occurrence.id, day(routine)!.id)).run();
		log('log_done', kids[0]);
		overnight();
		expect(day(routine)).toMatchObject({ notes: 'Overslept', ...noted });
		// The same each time it is looked at.
		settleAll(me, addDays(today, 1));
		expect(day(routine)).toMatchObject({ notes: 'Overslept', ...noted });
	});
});

it('opens on yesterday with the habits in it, also where nothing was logged and that is no miss', async () => {
	const yesterday = addDays(today, -1);
	const since = { startDate: yesterday };
	const routine = habitOf('Evening', { ...DAILY, start: yesterday }, { ...since, unlogged: 'ignore' });
	const kids = ['Dishes', 'Read'].map((name) => habitOf(name, { ...DAILY, start: yesterday }, { ...since, parentId: routine }));
	loadToday(me, today);
	const { id } = occurrenceFor(app, buildDay(app, routine, yesterday), { extra: true });
	const steps = async () => {
		const page = (await load({ locals: { account: { id: me } }, params: { id }, cookies: { get: () => undefined }, url: new URL(`http://x/log/${id}`) } as never)) as { routine?: { status: string; steps: { status: string }[] } };
		return page.routine && [page.routine.status, ...page.routine.steps.map((s) => s.status)];
	};
	expect(await steps()).toEqual(['due', 'missed', 'missed']);
	runAction(app, 'log_done', { habit: kids[0], date: yesterday });
	expect(await steps()).toEqual(['due', 'done', 'missed']);
	runAction(app, 'log_done', { habit: kids[1], date: yesterday });
	expect(await steps()).toEqual(['done', 'done', 'done']);
});

it('a routine logged on a day off keeps it where all that was due in it was done, and has no such day where not', () => {
	const begun = (inside: object[]) => {
		const routine = habitOf('Off', { ...DAILY, start: addDays(today, 1) });
		const kids = inside.map((s, i) => habitOf(`Step ${i}`, s, { parentId: routine }));
		occurrenceFor(app, buildDay(app, routine, null), { extra: true });
		runAction(app, 'log_done', { habit: kids[0] });
		loadToday(me, today);
		expect(day(routine)).toMatchObject({ status: 'due', extra: true, rollup: { done: 1, total: 2 } });
		return routine;
	};
	const [all, some] = [begun([DAILY, WEEKLY]), begun([DAILY, DAILY])];
	overnight();
	expect(day(all)).toMatchObject({ status: 'done', extra: true, rollup: { done: 1, total: 1 } });
	expect(day(some)).toBeUndefined();
});
