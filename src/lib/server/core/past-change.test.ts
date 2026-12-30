// A change to a past day goes all the way or not at all, and says where the day stands once everything that follows from
// it is counted: a day that is no miss when nobody logs it (twice a week, or a habit that ignores those) can go meanwhile.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { habit, occurrence } from '../db/schema';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { settleAll, userToday } from '../today';
import { addDays } from '#lib/engine/dates.ts';
import { ActionError, appActor, type Actor } from './actor';
import { runAgreed } from './agreed';
import { buildDay, change } from './day';
import { logDone } from './log';

let me: string;
let app: Actor;
let today: string;
let past: string;

type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAgreed(app, name, input) as Row;
const idOf = (name: string) => db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, name))).get()!.id;
const occ = (name: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, idOf(name)), eq(occurrence.date, past))).get();

const daily = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
const weekly = { kind: 'frequency', period: 'week', times: 2 };
const plain = (name: string, schedule: object, more: object = {}) => ({ op: 'add_habit', key: name.toLowerCase(), habit: { name, startDate: addDays(today, -20), schedule, ...more } });

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('past-change', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = userToday(me);
	past = addDays(today, -2);
	run('setup', {
		apply: true,
		changes: [
			{ op: 'add_task', key: 'weigh', task: { name: 'Scale', metrics: [{ name: 'Weight', type: 'number', required: true }] } },
			...['Evening', 'Morning'].flatMap((routine) => [
				plain(routine, daily, { unlogged: routine === 'Evening' ? 'ignore' : 'missed' }),
				plain(`${routine} dishes`, daily, { parentId: routine.toLowerCase() }),
				plain(`${routine} weight`, daily, { parentId: routine.toLowerCase(), variants: [{ name: 'Main', slots: [{ taskId: 'weigh' }] }] })
			]),
			plain('Swim', weekly),
			plain('Walk', daily)
		]
	});
	settleAll(me, today);
});

it.each([
	['Evening', 'none'],
	['Morning', 'missed']
])('Done on a routine says what is still open: %s', (routine, status) => {
	const done = () => run('log_done', { habit: routine, date: past, extra: true });
	expect(done()).toMatchObject({ habit: routine, status, left: [{ habit: `${routine} weight` }] });
	expect(occ(`${routine} dishes`)?.status).toBe('done');
	// The one that ignores days nobody logged has no such day for it.
	expect(occ(routine)?.status ?? 'none').toBe(status);
	run('log_value', { habit: `${routine} weight`, date: past, value: 70 });
	expect(done()).toMatchObject({ status: 'done' });
});

it('Undo says how the day counts, and a day that goes with it is none', () => {
	run('log_done', { habit: 'Swim', date: past, extra: true });
	const swim = run('log_undo', { habit: 'Swim', date: past });
	expect(swim.status).toBe(occ('Swim')?.status ?? 'none');
	run('log_done', { habit: 'Walk', date: past });
	expect(run('log_undo', { habit: 'Walk', date: past })).toMatchObject({ status: 'missed' });
});

it('one that is refused halfway leaves the days as they were', () => {
	const was = occ('Walk');
	const halfway = () =>
		change(app, buildDay(app, 'Walk', past), () => {
			logDone(app, { habit: 'Walk', date: past });
			expect(occ('Walk')?.status).toBe('done');
			throw new ActionError('invalid', 'No.');
		});
	expect(halfway).toThrow('No.');
	expect(occ('Walk')).toEqual(was);
});
