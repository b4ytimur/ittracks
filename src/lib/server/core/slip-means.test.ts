// A habit to break says what counts as a slip, in the person's words: the habit keeps it, reads
// (describe, today, setup_read) give it to an assistant before it logs one, and a template carries it.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '../db';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { getHabitForm } from '../repo/habits';
import { appActor, type Actor } from './actor';
import { catalog } from './actions';
import { runAgreed } from './agreed';
import { TEMPLATE_VERSION } from '#lib/template.ts';

let app: Actor;
type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAgreed(app, name, input) as Row;
const MEANS = 'Any cigarette, even one puff';
const habitNamed = (d: Row, name: string) => (d.habits as Row[]).find((h) => h.name === name)!;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	const me = await createAccount('slip-means', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	run('setup', {
		changes: [
			{ op: 'add_habit', habit: { name: 'No smoking', direction: 'break', slipMeans: MEANS } },
			{ op: 'add_habit', habit: { name: 'No sweets', direction: 'break' } },
			// Only a habit to break has slips: on a build habit it isn't kept.
			{ op: 'add_habit', habit: { name: 'Read', direction: 'build', slipMeans: 'x', schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] }, variants: [{ name: 'Default', slots: [] }] } }
		],
		apply: true
	});
});

describe('what counts as a slip', () => {
	it('is kept on a habit to break, and only there', () => {
		const d = run('describe');
		expect(getHabitForm(app.accountId, habitNamed(d, 'No smoking').id as string)!.slipMeans).toBe(MEANS);
		expect(getHabitForm(app.accountId, habitNamed(d, 'Read').id as string)!.slipMeans).toBe('');
	});

	it('is in describe (full and compact), today and setup_read, and only when set', () => {
		expect(habitNamed(run('describe'), 'No smoking').slipMeans).toBe(MEANS);
		expect(habitNamed(run('describe', { compact: true }), 'No smoking').slipMeans).toBe(MEANS);
		expect(habitNamed(run('describe'), 'No sweets')).not.toHaveProperty('slipMeans');
		const t = run('today') as { break: Row[] };
		expect(t.break.find((b) => b.habit === 'No smoking')!.slipMeans).toBe(MEANS);
		expect(t.break.find((b) => b.habit === 'No sweets')).not.toHaveProperty('slipMeans');
		const s = run('setup_read', { ref: 'habits' }) as { habits: Row[] };
		expect(s.habits.find((h) => h.name === 'No smoking')!.slipMeans).toBe(MEANS);
	});

	it('changes with edit_habit, and the preview says so', () => {
		const r = run('setup', { changes: [{ op: 'edit_habit', habit: 'No sweets', set: { slipMeans: 'Anything sweet after dinner' } }] }) as { changes: Row[] };
		expect(r.changes[0].summary).toMatch(/What counts as a slip|slipMeans/);
		run('setup', { changes: [{ op: 'edit_habit', habit: 'No sweets', set: { slipMeans: 'Anything sweet after dinner' } }], apply: true });
		expect(habitNamed(run('describe'), 'No sweets').slipMeans).toBe('Anything sweet after dinner');
	});

	it('travels in a template', () => {
		const file = (run('setup_read', { ref: 'habit:No smoking', as: 'template' }) as { template: { version: number; habit: Row } }).template;
		expect(file.version).toBe(TEMPLATE_VERSION);
		expect(file.habit.slipMeans).toBe(MEANS);
		run('setup', { changes: [{ op: 'add_template', template: { ...file, habit: { ...file.habit, name: 'No smoking again' } } }], apply: true });
		expect(habitNamed(run('describe'), 'No smoking again').slipMeans).toBe(MEANS);
	});

	it('log_slip tells an assistant to check it', () => {
		const slip = (catalog(app).actions as { name: string; description: string }[]).find((a) => a.name === 'log_slip')!;
		expect(slip.description).toContain('slipMeans');
	});
});
