// A weekly or monthly target that ends short is missed on the period's last free days (a Sunday,
// for a week), so habit_summary leaves those misses out of byWeekday and counts them apart:
// they say nothing about the weekday. Fixed days keep their misses by weekday.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '../db';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { userToday } from '../today';
import { addDays, weekStart } from '#lib/engine/dates.ts';
import { placedByPeriod } from '#lib/engine/unlogged.ts';
import type { Schedule } from '#lib/engine/schedule.ts';
import { appActor, type Actor } from './actor';
import { runAction } from './actions';

let app: Actor;
let start: string;
let end: string;

type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Row;
const summary = (name: string) => (run('habit_summary', { from: start, to: end, habits: [name] }).habits as Row[])[0];
const habit = (name: string, schedule: unknown, extra: Row = {}) => ({ name, direction: 'build', startDate: start, schedule, ...extra });

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	const me = await createAccount('period-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	// Two whole weeks before this one, Monday to Sunday.
	end = addDays(weekStart(userToday(me)), -1);
	start = addDays(end, -13);
	run('setup', {
		changes: [
			{ op: 'add_habit', habit: habit('Run', { kind: 'frequency', times: 3, period: 'week' }) },
			{ op: 'add_habit', habit: habit('Stretch', { kind: 'weekly', days: [0] }) },
			{ op: 'add_habit', habit: habit('Swim', { kind: 'frequency', times: 2, period: 'week' }, { unlogged: 'ignore' }) }
		],
		apply: true
	});
	// Run: Monday and Tuesday each week, one short of three.
	for (const monday of [start, addDays(start, 7)]) for (const d of [monday, addDays(monday, 1)]) run('log_done', { habit: 'Run', date: d });
});

describe('byWeekday', () => {
	it("leaves a weekly target's misses out, and counts them in periodMisses", () => {
		const s = summary('Run');
		expect(s).toMatchObject({ done: 4, missed: 2, rate: 66.7 });
		expect(s.byWeekday).toEqual([
			{ weekday: 'Mon', done: 2, missed: 0 },
			{ weekday: 'Tue', done: 2, missed: 0 }
		]);
		expect(s.periodMisses).toMatchObject({ missed: 2 });
		expect((s.periodMisses as Row).unlogged).toBeUndefined();
	});

	it('keeps the misses of fixed days on their weekday, with no periodMisses', () => {
		const s = summary('Stretch');
		expect(s.byWeekday).toEqual([{ weekday: 'Mon', done: 0, missed: 2 }]);
		expect(s.periodMisses).toBeUndefined();
	});

	it('does the same for days nobody logged, on a habit that ignores them', () => {
		const s = summary('Swim');
		expect(s).toMatchObject({ missed: 0, unlogged: 4 });
		expect(s.byWeekday).toEqual([]);
		expect(s.periodMisses).toMatchObject({ missed: 0, unlogged: 4 });
	});
});

describe('placedByPeriod', () => {
	const weekly: Schedule = { kind: 'frequency', times: 3, period: 'week', variantId: 'v' };
	const fixed: Schedule = { kind: 'weekly', days: { 0: 'v' } } as Schedule;

	it('is true for N times a week or month, and false for fixed days', () => {
		expect(placedByPeriod(weekly, '2026-12-13')).toBe(true);
		expect(placedByPeriod(fixed, '2026-12-14')).toBe(false);
	});

	it('looks at the phase the day falls in', () => {
		const phases = {
			kind: 'phases',
			start: '2026-11-02',
			phases: [
				{ length: 2, unit: 'week', schedule: weekly },
				{ length: null, unit: 'week', schedule: fixed }
			]
		} as unknown as Schedule;
		expect(placedByPeriod(phases, '2026-11-08')).toBe(true);
		expect(placedByPeriod(phases, '2026-11-23')).toBe(false);
	});
});
