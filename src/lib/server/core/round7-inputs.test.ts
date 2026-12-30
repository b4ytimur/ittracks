// What the tools do with what they can't take: an argument they don't have, a time or a page that isn't one, two things
// that don't go together. Each is refused by name, since an answer that left it out would be for something else.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '../db';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { userToday } from '../today';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './actor';
import { runAgreed } from './agreed';
import { quickBody, quickParams } from './quick';

let app: Actor;
let today: string;
type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAgreed(app, name, input) as Row;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	const me = await createAccount('inputs-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = userToday(me);
	const daily = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	run('setup', {
		apply: true,
		changes: [
			{ op: 'add_task', key: 'water', task: { name: 'Glasses drunk', metrics: [{ name: 'Glasses', type: 'count' }] } },
			{ op: 'add_task', key: 'scale', task: { name: 'Change', metrics: [{ name: 'Kilos', type: 'number', unit: 'kg', sameDay: 'add' }] } },
			{ op: 'add_habit', habit: { name: 'Drink water', startDate: addDays(today, -6), schedule: daily, variants: [{ name: 'Default', slots: [{ taskId: 'water', targets: { Glasses: 8 } }] }] } },
			{ op: 'add_habit', habit: { name: 'Weight change', startDate: addDays(today, -6), schedule: daily, variants: [{ name: 'Default', slots: [{ taskId: 'scale' }] }] } },
			{ op: 'add_habit', habit: { name: 'No smoking', direction: 'break', startDate: addDays(today, -6) } }
		]
	});
});

describe('an argument the tool doesn’t have', () => {
	it('is refused, with the one it was likely meant as', () => {
		expect(() => run('logs', { habit: 'Drink water' })).toThrow(/Unknown argument “habit”. Did you mean “habits”\?/);
		expect(() => run('analysis_options', { date: today })).toThrow(/Unknown argument “date”. analysis_options takes none\./);
		expect(() => run('logs', { habits: ['Drink water'] })).not.toThrow();
	});
});

describe('log_many', () => {
	const many = (entries: unknown[], more: Row = {}) => run('log_many', { entries, ...more }) as Row & { logs: Row[] };
	const good = { habit: 'Drink water', value: 2 };
	const bad = () => [{ habit: 'Drink tea', value: 1 }, { habit: 'Drink water', date: '2025-02-30' }, { habit: 'Drink water', date: addDays(today, 1) }, { habit: 'Drink water', value: 2, level: 'minimum' }, { habit: 'Drink water', date: today, dates: [today] }];
	it('says what is wrong with each entry, and still shows the others', () => {
		const p = many([good, ...bad()]);
		expect(p.logs[0]).toMatchObject({ habit: 'Drink water', did: 'value', value: 2 });
		expect(p.logs.slice(1).map((l) => l.entry)).toEqual([2, 3, 4, 5, 6]);
		expect(p.logs.slice(1).map((l) => String(l.error))).toEqual([expect.stringMatching(/Drink tea/), expect.stringMatching(/not a date/), expect.stringMatching(/in the future/), expect.stringMatching(/^level is for/), expect.stringMatching(/date or dates/)]);
		expect(p.summary).toMatch(/5 can't be logged/);
	});
	it('logs none of them when one can’t be, and says which', () => {
		expect(() => many([good, bad()[0]], { apply: true })).toThrow(/^Entry 2 \(Drink tea, .*Nothing was logged\./);
		expect((run('logs', { habits: ['Drink water'], status: ['done'] }).rows as Row[]).length).toBe(0);
	});
});

describe('numbers, times and pages', () => {
	it('a count never goes below none, a plain number does', () => {
		run('log_value', { habit: 'Drink water', value: 2 });
		expect(run('log_value', { habit: 'Drink water', value: -5 }).value).toBe(0);
		expect(run('log_value', { habit: 'Weight change', value: -0.4 }).value).toBe(-0.4);
	});
	it('a slip or a craving takes a time of day or none, on a day the habit had', () => {
		expect(() => run('log_slip', { habit: 'No smoking', time: '99:99' })).toThrow(/not a time of day/);
		expect(() => run('log_craving', { habit: 'No smoking', time: '7pm' })).toThrow(/not a time of day/);
		expect(() => run('log_craving', { habit: 'No smoking', date: addDays(today, -30) })).toThrow(/started on/);
		expect(() => run('log_slip', { habit: 'No smoking', time: '23:59', date: addDays(today, -1) })).not.toThrow();
	});
	it('a page is a cursor from the page before, and a range can begin before any log', () => {
		expect(() => run('logs', { cursor: '2026-99-99' })).toThrow(/no cursor/);
		expect(() => run('series', { from: '0001-01-01', bucket: 'week' })).not.toThrow();
		expect(() => run('series', { range: 'since:2025-13-40' })).toThrow(/not a date/);
	});
});

describe('a word it doesn’t know, further in', () => {
	it('is refused where it stands, not left out', () => {
		expect(() => run('stats_describe', { measure: { source: 'outcomes', habit: 'Drink water' } })).toThrow(/Unknown argument “habit” in measure\. Did you mean “habits”\?/);
		expect(() => run('log_many', { entries: [{ habit: 'Drink water', valeu: 3 }] })).toThrow(/Unknown argument “valeu” in entries\[0\]/);
	});
	it('in a quick log too: a body’s names, and what mode, how and level can be', () => {
		expect(() => quickBody({ amount: '1' })).toThrow(/“amount” is nothing a quick log takes/);
		expect(() => quickBody({ value: '1', mode: 'set', reply: 'text' })).not.toThrow();
		expect(() => quickParams((k) => (k === 'mode' ? 'replace' : null))).toThrow(/“replace” is no mode\. Use add, set\./);
	});
});

describe('Done on a Variant never logged', () => {
	const legs = () => (run('logs', { habits: ['Two days'] }).rows as Row[]).filter((r) => r.status === 'done').length;
	it('has nothing for “same” to copy, and a plain Done says it filled in the plan', () => {
		run('setup', {
			apply: true,
			changes: [
				{ op: 'add_task', key: 'press', task: { name: 'Press', metrics: [{ name: 'Weight', type: 'number', unit: 'kg' }] } },
				{ op: 'add_task', key: 'squat', task: { name: 'Squat', metrics: [{ name: 'Weight', type: 'number', unit: 'kg' }] } },
				{
					op: 'add_habit',
					habit: {
						name: 'Two days',
						startDate: addDays(today, -1),
						schedule: { kind: 'rotation', step: 'variant', order: [{ variantId: 'Push', restDays: 0 }, { variantId: 'Legs', restDays: 0 }], onMiss: 'wait', weekdays: [] },
						variants: [{ name: 'Push', slots: [{ taskId: 'press', targets: { Weight: 60 } }] }, { name: 'Legs', slots: [{ taskId: 'squat', targets: { Weight: 100 } }] }]
					}
				}
			]
		});
		run('log_value', { habit: 'Two days', value: 62.5, date: addDays(today, -1) });
		expect(legs()).toBe(1);
		expect(() => run('log_done', { habit: 'Two days', how: 'same' })).toThrow(/^Two days \(Legs\) has no earlier log to copy/);
		expect(legs()).toBe(1);
		const r = run('log_done', { habit: 'Two days' });
		expect(r).toMatchObject({ status: 'done', note: expect.stringMatching(/no earlier log to copy/) });
		expect(legs()).toBe(2);
	});
	it('says nothing more of a day it could copy', () => {
		run('log_value', { habit: 'Drink water', value: 8, date: addDays(today, -1), mode: 'set' });
		run('log_undo', { habit: 'Drink water' });
		expect(run('log_done', { habit: 'Drink water', how: 'same' })).not.toHaveProperty('note');
	});
});

describe('a part of the day in setup', () => {
	it('is one Settings has, in any case, and any other is refused', () => {
		const add = (name: string, range: string) => ({ op: 'add_habit', habit: { name, startDate: today, schedule: { kind: 'interval', every: 1 }, cue: { range } } });
		expect(() => run('setup', { changes: [add('Tea', 'Zzz')] })).toThrow(/no part of the day “Zzz”/);
		run('setup', { apply: true, changes: [{ op: 'settings', set: { ranges: [{ name: 'Evening', start: '18:00', end: '22:00' }] } }, add('Tea', 'evening')] });
		expect((run('setup_read', { ref: 'habit:Tea' }) as { form: { cue: { range: string } } }).form.cue.range).toBe('Evening');
		expect(() => run('setup', { changes: [add('Milk', 'Morning')] })).toThrow(/There are: Evening\./);
	});
});
