// What a log tool answers: the day before and after the call, whether it changed anything, the time
// and level as History reads them, progress against the level logged, and an undo id on log_undo
// that log_restore takes to put the day back with its time and level.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { event, habit, occurrence } from '../db/schema';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { userToday } from '../today';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './actor';
import { runAction } from './actions';

let me: string;
let app: Actor;
let today: string;

type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Row;
const occ = (name: string, date = today) => {
	const id = db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, name))).get()!.id;
	return db.select().from(occurrence).where(and(eq(occurrence.habitId, id), eq(occurrence.date, date))).get()!;
};

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('answers-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = userToday(me);
	const daily = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	const levels = { enabled: true, minimum: 'Two', target: 'All three', stretch: '' };
	const reps = (key: string, name: string) => ({ op: 'add_task', key, task: { name, metrics: [{ name: 'Reps', type: 'count', repeats: true }] } });
	run('setup', {
		apply: true,
		changes: [
			reps('cat', 'Cat-cow'),
			reps('bridge', 'Bridge'),
			reps('dog', 'Bird dog'),
			{
				op: 'add_habit',
				habit: {
					name: 'Back',
					startDate: addDays(today, -3),
					schedule: daily,
					levels,
					variants: [
						{
							name: 'Main',
							slots: [
								{ taskId: 'cat', sets: 1, targets: { Reps: 10 }, minSets: 1 },
								{ taskId: 'bridge', sets: 2, targets: { Reps: 10 }, minSets: 1 },
								{ taskId: 'dog', sets: 2, targets: { Reps: 8 } }
							]
						}
					]
				}
			},
			{ op: 'add_habit', habit: { name: 'Stretch', startDate: addDays(today, -3), schedule: daily, levels } }
		]
	});
});

describe('log tool answers', () => {
	it('say the day before and after, with Target as the level of a plain done', () => {
		const r = run('log_done', { habit: 'Stretch' });
		expect(r).toMatchObject({ status: 'done', level: 'target', changed: true, before: { status: 'none', level: null } });
		expect(r.time).toMatch(/^\d\d:\d\d$/);
	});

	it('on a day already done change nothing, or only the level when another is given', () => {
		const same = run('log_done', { habit: 'Stretch', how: 'mark' });
		expect(same).toMatchObject({ already: true, changed: false, level: 'target' });
		expect(same.before).toEqual({ status: 'done', level: 'target', progress: null, time: same.time });
		const was = occ('Stretch').finishedAt?.getTime();
		const lower = run('log_done', { habit: 'Stretch', how: 'mark', level: 'minimum' });
		expect(lower).toMatchObject({ changed: true, level: 'minimum', before: { level: 'target' } });
		expect(lower).not.toHaveProperty('already');
		expect(occ('Stretch').finishedAt?.getTime()).toBe(was);
		expect(db.select().from(event).where(and(eq(event.accountId, me), eq(event.type, 'log.saved'))).all()).toHaveLength(1);
	});

	it('measure a Minimum log by the Minimum plan', () => {
		const r = run('log_done', { habit: 'Back', how: 'targets', level: 'minimum' });
		expect(r).toMatchObject({ status: 'done', level: 'minimum', progress: '2 of 2 steps' });
		const full = run('log_done', { habit: 'Back', date: addDays(today, -1), how: 'targets' });
		expect(full).toMatchObject({ level: 'target', progress: '3 of 3 steps' });
	});

	it('log_undo gives an undo id, and log_restore brings back the time and level', () => {
		const was = occ('Stretch');
		const u = run('log_undo', { habit: 'Stretch', clear: true });
		expect(u).toMatchObject({ status: 'due', changed: true, before: { status: 'done', level: 'minimum' } });
		expect(u.undo).toEqual(expect.any(String));
		const back = run('log_restore', { undo: u.undo }) as { restored: { now: Row }[]; kept: string[] };
		expect(back.kept).toEqual([]);
		expect(back.restored[0].now).toMatchObject({ status: 'done', level: 'minimum', time: (u.before as Row).time });
		expect(occ('Stretch').finishedAt?.getTime()).toBe(was.finishedAt?.getTime());
		// Nothing to put back: no undo id.
		expect(run('log_undo', { habit: 'Stretch', date: addDays(today, -2) })).toMatchObject({ changed: false, undo: null });
	});
});
