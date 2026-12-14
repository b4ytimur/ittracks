// A habit that ignores days nobody logged has no row for them, so the read tools count them on
// their own: describe and habit_summary show them as unlogged, apart from missed and the rate.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '../db';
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
const described = (name: string) => (run('describe').habits as Row[]).find((h) => h.name === name)!;
const summary = (name: string, days = 30) => (run('habit_summary', { days, habit: name }).habits as Row[])[0];

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('unlogged-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = userToday(me);
	const habit = {
		name: 'Back and glutes',
		direction: 'build',
		startDate: addDays(today, -20),
		schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] },
		unlogged: 'ignore'
	};
	run('setup', { changes: [{ op: 'add_habit', habit }], apply: true });
	for (const back of [2, 5, 9, 14]) run('log_done', { habit: 'Back and glutes', date: addDays(today, -back) });
});

describe('days nobody logged, on a habit that ignores them', () => {
	it('describe says how the habit counts them, and how many there were', () => {
		const h = described('Back and glutes');
		expect(h.unlogged).toBe('ignore');
		// Twenty days before today, four of them done.
		expect(h.totals).toEqual({ done: 4, missed: 0, skipped: 0, unlogged: 16 });
	});

	it('habit_summary counts them apart from missed and the rate, by weekday too', () => {
		const s = summary('Back and glutes');
		expect(s).toMatchObject({ done: 4, missed: 0, unlogged: 16, rate: 100 });
		expect(s.rateMeans).toMatch(/ignores days nobody logged/);
		const byDay = s.byWeekday as { done: number; unlogged?: number }[];
		expect(byDay.reduce((n, w) => n + (w.unlogged ?? 0), 0)).toBe(16);
		expect(byDay.reduce((n, w) => n + w.done, 0)).toBe(4);
		// Only the range asked for.
		expect(summary('Back and glutes', 7).unlogged).toBe(4);
	});

	it('once they count as missed, they are misses and nothing is unlogged', () => {
		run('setup', { changes: [{ op: 'edit_habit', habit: 'Back and glutes', set: { unlogged: 'missed' } }], apply: true });
		const h = described('Back and glutes');
		expect(h.unlogged).toBe('missed');
		expect(h.totals).toEqual({ done: 4, missed: 16, skipped: 0 });
		const s = summary('Back and glutes');
		expect(s).toMatchObject({ done: 4, missed: 16 });
		expect(s).not.toHaveProperty('unlogged');
		expect(s.rateMeans).not.toMatch(/ignores/);
	});
});
