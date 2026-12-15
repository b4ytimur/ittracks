// A habit marked private is kept from keys without private access: every read leaves it out (and
// what is inside it, and the Tasks only it uses), nothing can point at it, and a full export needs
// private access. A key with it, and the app, see everything.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '../db';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { appActor, type Actor } from './actor';
import { runAction } from './actions';
import { actorForKey, createKey } from './tokens';
import { exportJson } from './export';

let me: string;
let app: Actor;
let keyAi: string;
let keyAll: string;
const ai = () => actorForKey(keyAi)!;
const all = () => actorForKey(keyAll)!;
type Row = Record<string, unknown>;
const run = (a: Actor, name: string, input: unknown = {}) => runAction(a, name, input) as Row;
const setup = (changes: unknown[]) => run(app, 'setup', { changes, apply: true });

/** Words that only the private habits, their Tasks and their logs hold. */
const SECRET = ['Secret meds', 'Pill box', 'Dose mg', 'Secret vice', 'Hidden group', 'Inner walk', 'took it late', 'slipped at noon'];
const leaks = (v: unknown) => SECRET.filter((w) => JSON.stringify(v).includes(w));

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('private-habits', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	setup([
		{ op: 'add_task', key: 'pill', task: { name: 'Pill box', metrics: [{ name: 'Dose mg', type: 'number' }] } },
		{ op: 'add_task', key: 'walk', task: { name: 'Walk', metrics: [{ name: 'Minutes', type: 'duration' }] } },
		{ op: 'add_habit', key: 'meds', habit: { name: 'Secret meds', direction: 'build', private: true, schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] }, variants: [{ name: 'Default', slots: [{ taskId: 'pill' }] }] } },
		{ op: 'add_habit', key: 'vice', habit: { name: 'Secret vice', direction: 'break', private: true } },
		{ op: 'add_habit', key: 'grp', habit: { name: 'Hidden group', direction: 'build', private: true, schedule: { kind: 'group', target: null, minimum: null } } },
		{ op: 'add_habit', habit: { name: 'Inner walk', direction: 'build', parentId: 'grp', schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] }, variants: [{ name: 'Default', slots: [{ taskId: 'walk' }] }] } },
		// A habit anyone may see, whose cue points at a private one.
		{ op: 'add_habit', habit: { name: 'Walking', direction: 'build', cue: { afterHabitId: 'meds' }, schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] }, variants: [{ name: 'Default', slots: [{ taskId: 'walk' }] }] } },
		{ op: 'pause', habit: 'Secret meds', from: '2026-12-01', to: '2026-12-02', note: 'Away' },
		{ op: 'pin', habit: 'Secret meds' }
	]);
	run(app, 'log_value', { habit: 'Secret meds', field: 'Dose mg', value: 5 });
	run(app, 'log_done', { habit: 'Secret meds' });
	run(app, 'write_log_note', { habit: 'Secret meds', text: 'took it late' });
	run(app, 'log_slip', { habit: 'Secret vice', notes: 'slipped at noon' });
	run(app, 'log_done', { habit: 'Walking' });
	const a = createKey(me, { name: 'AI', scopes: ['read', 'log', 'notes', 'edit', 'export'], habitIds: null });
	const b = createKey(me, { name: 'All', scopes: ['read', 'log', 'notes', 'edit', 'export', 'private'], habitIds: null });
	if ('error' in a || 'error' in b) throw new Error('no key');
	keyAi = a.secret;
	keyAll = b.secret;
});

const READS: [string, unknown][] = [
	['describe', {}],
	['describe', { archived: true }],
	['describe', { compact: true }],
	['today', {}],
	['logs', { days: 7 }],
	['values', { days: 7 }],
	['habit_summary', { days: 7 }],
	['events', {}],
	['search_notes', {}],
	['record', { ref: `day:${new Date().toISOString().slice(0, 10)}` }],
	['setup_read', { ref: 'habits' }],
	['setup_read', { ref: 'habits', fields: ['cue.afterHabitId', 'private'] }],
	['setup_read', { ref: 'settings' }],
	['setup_read', { ref: 'stats' }],
	['setup_read', { ref: 'habit:Walking' }],
	['stats_groups', { measure: { source: 'outcomes' }, by: 'weekday', days: 7 }],
	['series', { source: 'outcomes', split: 'habit', days: 7 }],
	['bulk', { action: { name: 'archive_tasks' }, filter: {} }],
	['bulk', { action: { name: 'archive' }, filter: {} }]
];

describe('a key without private access', () => {
	it('reads nothing of a private habit, what is inside it, or the Tasks only they use', () => {
		for (const [name, input] of READS) expect(leaks(run(ai(), name, input)), `${name} ${JSON.stringify(input)}`).toEqual([]);
	});

	it('is told how many habits are left out', () => {
		const d = run(ai(), 'describe');
		expect(d.access).toMatchObject({ allHabits: false, privateLeftOut: 4 });
		expect((d.habits as Row[]).map((h) => h.name)).toEqual(['Walking']);
		// Walk is used by Walking too, so it stays.
		expect((d.tasks as Row[]).map((t) => t.name)).toEqual(['Walk']);
	});

	it('says a visible habit points at “a private habit”, not its name', () => {
		const r = run(ai(), 'setup_read', { ref: 'habits' }) as { habits: Row[] };
		expect(r.habits[0].cue).toBe('after a private habit');
	});

	it("can't point at one, by name or id", () => {
		expect(() => run(ai(), 'log_done', { habit: 'Secret meds' })).toThrow(/No habit/);
		expect(() => run(ai(), 'setup', { changes: [{ op: 'edit_habit', habit: 'Secret meds', set: { name: 'x' } }] })).toThrow(/No habit/);
		expect(() => run(ai(), 'setup_read', { ref: 'task:Pill box' })).toThrow(/No Task/);
		const ids = (run(app, 'describe') as { habits: Row[] }).habits.map((h) => h.id as string);
		for (const id of ids.filter((x) => x !== (run(ai(), 'describe') as { habits: Row[] }).habits[0].id)) expect(() => run(ai(), 'habit_summary', { habit: id })).toThrow();
		expect(JSON.stringify(run(ai(), 'bulk', { action: { name: 'archive_tasks' }, filter: {} }))).toContain('Walk');
		expect(() => run(ai(), 'bulk', { action: { name: 'archive_tasks' }, ids: ['Pill box'] })).toThrow(/No Task/);
	});

	it('still sets up what it can see', () => {
		const r = run(ai(), 'setup', { changes: [{ op: 'edit_habit', habit: 'Walking', set: { reframe: 'I get to walk' } }] });
		expect(leaks(r)).toEqual([]);
		expect(r.preview).toBe(true);
	});

	it("can't download a full export", () => {
		expect(() => exportJson(ai())).toThrow(/private access/);
	});

	it('loses sight of a habit the moment it is marked private', () => {
		setup([{ op: 'edit_habit', habit: 'Walking', set: { private: true } }]);
		expect((run(ai(), 'describe').habits as Row[]).length).toBe(0);
		expect(() => run(ai(), 'log_done', { habit: 'Walking' })).toThrow(/No habit/);
		setup([{ op: 'edit_habit', habit: 'Walking', set: { private: false } }]);
		expect((run(ai(), 'describe').habits as Row[]).map((h) => h.name)).toEqual(['Walking']);
	});
});

describe('a key with private access, and the app', () => {
	it('see every habit', () => {
		for (const a of [all(), app]) {
			const d = run(a, 'describe');
			expect((d.habits as Row[]).map((h) => h.name).sort()).toEqual(['Hidden group', 'Inner walk', 'Secret meds', 'Secret vice', 'Walking']);
			expect((d.access as Row).privateLeftOut).toBeUndefined();
		}
		expect(leaks(run(all(), 'search_notes', {}))).toEqual(expect.arrayContaining(['took it late', 'slipped at noon']));
		expect(() => exportJson(all())).not.toThrow();
	});
});
