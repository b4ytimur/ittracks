// describe is the first call of every chat, so what it carries matters: archived habits stay out
// unless asked for, compact gives names and ids only, and setup_guide writes each repeated
// pattern (a UUID's) once.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '../db';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { appActor, type Actor } from './actor';
import { runAction } from './actions';
import { patternsOnce } from './setup-guide';

let app: Actor;

type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Row;
const names = (d: Row) => (d.habits as Row[]).map((h) => h.name);
const taskNames = (d: Row) => (d.tasks as Row[]).map((t) => t.name);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	const me = await createAccount('describe-light', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	for (const from of ['beginner-5x5', 'drink-water', 'reading', 'stretching'])
		run('setup', { changes: [{ op: 'add_template', from }], apply: true });
	run('setup', {
		changes: [
			{ op: 'add_task', key: 'p', task: { name: 'Old drill', metrics: [{ name: 'Reps', type: 'count', repeats: true }] } },
			{ op: 'add_task', key: 'q', task: { name: 'Plank hold', metrics: [{ name: 'Time', type: 'duration', unit: 'sec' }] } },
			{ op: 'add_habit', habit: { name: 'Old plan', direction: 'build', schedule: { kind: 'weekly', days: [0, 2, 4] }, variants: [{ name: 'Default', slots: [{ taskId: 'p' }] }] } },
			{ op: 'add_habit', habit: { name: 'Core', direction: 'build', schedule: { kind: 'weekly', days: [1, 3] }, variants: [{ name: 'Default', slots: [{ taskId: 'q' }] }] } }
		],
		apply: true
	});
	// An archived habit, an archived Task nothing listed uses, and an archived Task a listed habit still uses.
	run('setup', { changes: [{ op: 'archive', habit: 'Old plan' }, { op: 'archive', task: 'Old drill' }, { op: 'archive', task: 'Plank hold' }], apply: true });
});

describe('describe leaves archived things out unless asked', () => {
	it('lists only habits in use, and counts what it left out', () => {
		const d = run('describe');
		expect(names(d)).not.toContain('Old plan');
		expect(names(d)).toContain('Core');
		expect(taskNames(d)).not.toContain('Old drill');
		// Archived, but Core still uses it: kept, so Core's Slot can be read.
		expect(taskNames(d)).toContain('Plank hold');
		expect(d.leftOut).toMatchObject({ archivedHabits: 1, archivedTasks: 1 });
	});

	it('archived: true lists everything, with no leftOut', () => {
		const d = run('describe', { archived: true });
		expect(names(d)).toContain('Old plan');
		expect(taskNames(d)).toContain('Old drill');
		expect(d.leftOut).toBeUndefined();
	});

	it('record still reads an archived habit in full', () => {
		expect(run('record', { ref: 'habit:Old plan' })).toMatchObject({ name: 'Old plan', archived: true });
	});
});

describe('compact', () => {
	it('keeps ids, names, schedule and totals, and drops targets and option ids', () => {
		const full = run('describe');
		const short = run('describe', { compact: true });
		const water = (short.habits as Row[]).find((h) => h.name === 'Drink water')!;
		expect(Object.keys(water)).toEqual(expect.arrayContaining(['id', 'name', 'schedule', 'variants', 'totals']));
		const v = (water.variants as Row[])[0];
		expect(v.id).toBeTruthy();
		expect((v.tasks as unknown[]).every((t) => typeof t === 'string')).toBe(true);
		const task = (short.tasks as Row[]).find((t) => (t.fields as string[]).length)!;
		expect(typeof (task.fields as unknown[])[0]).toBe('string');
		expect(JSON.stringify(short)).not.toContain('"targets"');
		const sizes = { full: JSON.stringify(full).length, compact: JSON.stringify(short).length };
		expect(sizes.compact).toBeLessThan(sizes.full * 0.6);
	});

	it('writes a field as one line: type, unit, per set, and a choice\'s options', () => {
		run('setup', {
			changes: [{ op: 'add_task', task: { name: 'Mood check', metrics: [{ name: 'Mood', type: 'choice', choices: ['Low', 'OK', 'High'] }] } }],
			apply: true
		});
		const short = run('describe', { compact: true });
		const plank = (short.tasks as Row[]).find((t) => t.name === 'Plank hold')!;
		expect(plank.fields).toEqual(['Time (duration, sec)']);
		expect(plank.archived).toBe(true);
		const mood = (short.tasks as Row[]).find((t) => t.name === 'Mood check')!;
		expect(mood.fields).toEqual(['Mood (choice: Low | OK | High)']);
	});
});

describe('setup_guide writes a repeated pattern once', () => {
	const UUID = '0-9a-fA-F';

	it('the habit topic names format uuid on each id, and its pattern only under formats', () => {
		const g = run('setup_guide', { topic: 'habit' }) as Row;
		const text = JSON.stringify(g);
		expect(text).toContain('"format":"uuid"');
		expect(text.split(UUID).length - 1).toBe(5); // the one pattern under formats
		expect((g.formats as Row).uuid).toContain(UUID);
	});

	it('a pattern that shows up once, or differs, stays where it is', () => {
		const one = { a: { type: 'string', format: 'uuid', pattern: 'X' } };
		expect(patternsOnce(one)).toEqual(one);
		const out = patternsOnce({ a: { format: 'uuid', pattern: 'X' }, b: { format: 'uuid', pattern: 'X' }, c: { format: 'uuid', pattern: 'Y' } });
		expect(out).toMatchObject({ a: { format: 'uuid' }, b: { format: 'uuid' }, c: { format: 'uuid', pattern: 'Y' }, formats: { uuid: 'X' } });
		expect(out.a).not.toHaveProperty('pattern');
	});
});
