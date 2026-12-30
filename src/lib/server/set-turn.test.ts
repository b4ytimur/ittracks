// Two Tasks done in turns (a superset), against a real (in-memory) database: it stays with the sets it was done in, and
// changes nothing that is counted.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { canRepeat, lastLog, reopen, sameAsLast, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { TURN } from '#lib/set-turn.ts';
import { appActor, type Actor } from './core/actor';
import { buildDay, occurrenceFor } from './core/day';
import { runAction } from './core/actions';
import { recapFor } from './stats';
import { actions } from '../../routes/(app)/log/[id]/+page.server';

let me: string;
let app: Actor;
let today: string;
const [pressReps, rowReps, v, pressSlot, rowSlot] = Array.from({ length: 5 }, () => randomUUID());
let press: string;
let row: string;
let habitId: string;
const d = (n: number) => addDays(today, n);
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Record<string, unknown>;
const logOn = (date: string) => occurrenceFor(app, buildDay(app, habitId, date)).id;
const saved = (date: string, task: string) => {
	const o = db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get()!;
	return db.select({ values: entry.values }).from(entry).where(and(eq(entry.occurrenceId, o.id), eq(entry.taskId, task))).orderBy(asc(entry.sortOrder)).all().map((e) => e.values);
};
const a = (n: number, turn?: unknown) => ({ taskId: press, path: pressSlot, values: { [pressReps]: n, ...(turn ? { [TURN]: turn } : {}) } });
const b = (n: number, turn?: unknown) => ({ taskId: row, path: rowSlot, values: { [rowReps]: n, ...(turn ? { [TURN]: turn } : {}) } });
async function save(date: string, entries: object[], finish = true) {
	const body = new FormData();
	body.set('payload', JSON.stringify({ finish, stay: true, notes: '', entries }));
	const e = { request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, params: { id: logOn(date) }, cookies: { get: () => undefined } };
	return (await (actions.save as unknown as (e: unknown) => Promise<unknown>)(e)) as { status?: number | string };
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('set-turn', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
	const task = (name: string, id: string) => saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id, name: 'Reps', type: 'count', repeats: true }] }))!;
	press = task('Floor press', pressReps);
	row = task('One-arm row', rowReps);
	const slots = [[pressSlot, press], [rowSlot, row]].map(([id, taskId]) => ({ id, taskId, fillRule: null, sets: 2 }));
	habitId = saveHabit(me, null, habitForm.parse({ name: 'Upper body', direction: 'build', startDate: d(-20), variants: [{ id: v, name: 'Main', slots }], schedule: { kind: 'interval', every: 1, start: d(-20), variantId: v } }), today)!;
	await save(d(-3), [a(10), a(8, 'A1'), a(8, 'A1'), b(12, 'A2'), b(11, 'A2')]);
});

describe('a superset', () => {
	it('is saved with its sets, and refused when it is none', async () => {
		expect(saved(d(-3), press)).toEqual([a(10), a(8, 'A1'), a(8, 'A1')].map((e) => e.values));
		expect(saved(d(-3), row)).toEqual([b(12, 'A2'), b(11, 'A2')].map((e) => e.values));
		for (const turn of ['A', 'A0', 'a1', 7]) expect(await save(d(-4), [a(8, turn)])).toMatchObject({ status: 400 });
	});
	it('changes nothing about a Task’s sets', () => {
		expect(recapFor(me, [press], logOn(today), today)[press]).toMatchObject({ text: '10, 8, 8' });
	});
	it('is said beside each set where sets are listed', () => {
		const rows = run('values', { from: d(-3), to: d(-3) }).rows as { task: string; set: number; superset?: string }[];
		expect(rows.map((r) => [r.task, r.set, r.superset ?? null])).toEqual([['Floor press', 1, null], ['Floor press', 2, 'A1'], ['Floor press', 3, 'A1'], ['One-arm row', 1, 'A2'], ['One-arm row', 2, 'A2']]);
		const { csv } = run('values', { from: d(-3), to: d(-3), format: 'csv' }) as { csv: string };
		expect(csv.split('\n').slice(1).map((line) => line.split(',').at(-2))).toEqual(['', 'A1', 'A1', 'A2', 'A2']);
	});
	it('is found again next time by the log both are from', () => {
		const [x, y] = [lastLog(press, logOn(today), pressSlot), lastLog(row, logOn(today), rowSlot)];
		expect(x.id).toBe(logOn(d(-3)));
		expect(y).toMatchObject({ id: x.id, values: [{ [TURN]: 'A2' }, { [TURN]: 'A2' }] });
	});
	it('goes along with Same as last, but not with the rest of a log begun another way', async () => {
		expect(sameAsLast(logOn(d(-2)))).toBe('done');
		expect(saved(d(-2), press)).toEqual(saved(d(-3), press));
		expect(saved(d(-2), row)).toEqual(saved(d(-3), row));
		await save(d(-1), [a(9), a(9)], false);
		expect(sameAsLast(logOn(d(-1)))).toBe('done');
		expect(saved(d(-1), row)).toEqual([b(12), b(11)].map((e) => e.values));
	});
	it('stays when a Task is logged again by log_task', async () => {
		await save(today, [a(8, 'A1'), a(8, 'A1'), b(12, 'A2'), b(11, 'A2')]);
		run('log_task', { habit: 'Upper body', task: 'One-arm row', sets: [{ Reps: 12 }, { Reps: 10 }, { Reps: 9 }] });
		expect(saved(today, row)).toEqual([b(12, 'A2'), b(10, 'A2'), b(9)].map((e) => e.values));
	});
	it('is nothing to repeat by itself', () => {
		const id = logOn(today);
		reopen(id, true);
		db.update(occurrence).set({ status: 'done', finishedAt: new Date() }).where(eq(occurrence.id, id)).run();
		db.insert(entry).values({ id: randomUUID(), occurrenceId: id, taskId: press, path: pressSlot, values: { [TURN]: 'A1' }, sortOrder: 0 }).run();
		expect(canRepeat(habitId, { id: null, date: d(1), variantId: v })).toBe(false);
	});
});
