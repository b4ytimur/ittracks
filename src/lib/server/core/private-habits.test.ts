// A habit marked private is kept from keys without private access: every read leaves it out (and
// what is inside it, and the Tasks only it uses), nothing can point at it, and a full export needs
// private access. That stays so once it is deleted for good. A key with private access, and the app, see everything.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { habit } from '../db/schema';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { boardsWithout, getStats, statsContext } from '../stats';
import { KEEP_MS, sweep } from '../trash';
import { appActor, type Actor } from './actor';
import { runAction } from './actions';
import { actorForKey, createKey } from './tokens';
import { exportJson, importReplace } from './export';
import { privateHabitIds } from './private';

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

describe('the event log', () => {
	type Told = { seq: number; type: string; habitId: string | null; data: Row };
	const since = (a: Actor, after: number, limit = 500) => (run(a, 'events', { limit, after }) as { events: Told[] }).events;
	const last = () => since(app, 0).at(-1)!.seq;
	const by = (a: Actor, ...changes: unknown[]) => run(a, 'setup', { changes, apply: true }) as { undo: string; summary: string[] };
	const today = new Date().toISOString().slice(0, 10);
	const idOf = (name: string) => db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, name))).get()!.id;
	/** Gone for good: the day it could be put back is over. */
	const deleteForGood = (name: string) => {
		setup([{ op: 'delete', habit: name }]);
		sweep(Date.now() + KEEP_MS + 1000);
	};

	it('tells a setup change in its words only to the key that made it, or one with private access', () => {
		const from = last();
		const theirs = by(ai(), { op: 'edit_habit', habit: 'Walking', set: { reframe: 'I like to walk' } });
		setup([{ op: 'area', area: 'Clinic' }]);
		setup([{ op: 'measure', set: { name: 'Double dose', formula: '[Dose mg] * 2' } }]);
		expect(leaks(since(app, from))).toEqual(['Dose mg']);
		expect(since(all(), from).map((e) => e.data)).toEqual(since(app, from).map((e) => e.data));
		// What a formula or an Area is called says something of a private habit, and may have been changed since.
		expect(since(ai(), from).map((e) => e.data)).toEqual([
			{ undo: theirs.undo, summary: theirs.summary, habits: [idOf('Walking')], tasks: [] },
			{ habits: [], tasks: [] },
			{ habits: [], tasks: [] }
		]);
		run(ai(), 'setup_undo', { undo: theirs.undo });
		expect(since(ai(), from).at(-1)!.data).toEqual({ undo: theirs.undo, summary: theirs.summary, kept: [] });
	});

	it('leaves out a setup change about a private habit, or a Task only one uses, that touched neither', () => {
		const from = last();
		setup([{ op: 'pin', habit: 'Secret meds', pinned: false }]);
		setup([{ op: 'save_template', habit: 'Secret meds' }]);
		setup([{ op: 'stats', change: { op: 'habit.reset', habit: 'Secret meds' } }]);
		setup([{ op: 'stats', change: { op: 'card.save', where: { habit: 'Secret meds' }, card: { source: 'outcomes', title: 'Pills' } } }]);
		setup([{ op: 'edit_task', task: 'Pill box', set: { restTimerEnabled: false } }]);
		expect(since(ai(), from)).toEqual([]);
		// Its own too, from before the habit was marked private.
		by(ai(), { op: 'pin', habit: 'Walking' });
		by(ai(), { op: 'stats', change: { op: 'board.add', name: 'Walks' } });
		by(ai(), { op: 'stats', change: { op: 'card.save', where: { board: 'Walks' }, card: { source: 'outcomes', habits: ['Walking'], title: 'Walks a week' } } });
		by(ai(), { op: 'stats', change: { op: 'board.patch', board: 'Walks', filter: { habit: 'Walking' } } });
		expect(since(ai(), from)).toHaveLength(4);
		setup([{ op: 'edit_habit', habit: 'Walking', set: { private: true } }]);
		expect(since(ai(), from).map((e) => e.data.summary)).toEqual([['Add the Stats board “Walks”']]);
		setup([{ op: 'edit_habit', habit: 'Walking', set: { private: false } }]);
	});

	it('tells a bulk change by what it picked: habits, Tasks, fields and days', () => {
		const from = last();
		const bulk = (name: string, ids: string[], more: Row = {}) => run(app, 'bulk', { action: { name, ...more }, ids, apply: true }) as { batch: string };
		const undone = (b: { batch: string }) => run(app, 'bulk_undo', { batch: b.batch });
		const told = (a: Actor) => since(a, from).filter((e) => e.type.startsWith('bulk'));
		for (const h of ['Secret meds', 'Walking']) run(app, 'log_undo', { habit: h, clear: true });
		undone(bulk('skip', [`Secret meds@${today}`]));
		undone(bulk('convert_unit', ['Pill box'], { field: 'Dose mg', to: 'g', values: 'relabel' }));
		undone(bulk('archive_tasks', ['Pill box'], { archived: true }));
		undone(bulk('archive', ['Secret vice'], { archived: true }));
		expect(told(app)).toHaveLength(8);
		expect(told(ai())).toEqual([]);
		undone(bulk('skip', [`walk@${today}`]));
		undone(bulk('archive_tasks', ['Walk'], { archived: true }));
		undone(bulk('convert_unit', ['Walk'], { field: 'Minutes', to: 'h', values: 'relabel' }));
		expect(told(ai()).map((e) => e.type)).toEqual(Array(3).fill(['bulk.applied', 'bulk.undone']).flat());
		// However the day was asked for, it is kept by the habit's id.
		expect(told(ai())[0].data.ids).toEqual([`${idOf('Walking')}@${today}`]);
	});

	it('stays kept from it once the private habit is deleted for good, with what Stats had of it', () => {
		const from = last();
		const { undo } = setup([{ op: 'add_habit', habit: { name: 'Secret fling', direction: 'break', private: true } }]) as { undo: string };
		run(app, 'log_slip', { habit: 'Secret fling' });
		run(app, 'setup_undo', { undo });
		setup([{ op: 'add_habit', habit: { name: 'Secret fling two', direction: 'break', private: true } }]);
		const id = idOf('Secret fling two');
		run(app, 'log_slip', { habit: id });
		setup([
			{ op: 'stats', change: { op: 'board.add', name: 'Mine' } },
			{ op: 'stats', change: { op: 'card.save', where: { board: 'Mine' }, card: { source: 'slips', habits: [id], title: 'Secret fling count' } } },
			{ op: 'stats', change: { op: 'card.save', where: { habit: id }, card: { source: 'slips', habits: [id], title: 'Secret fling tab' } } },
			{ op: 'stats', change: { op: 'board.add', name: 'Secret fling board' } },
			{ op: 'stats', change: { op: 'board.patch', board: 'Secret fling board', filter: { habit: id } } }
		]);
		const said = (v: unknown) => JSON.stringify(v).includes('Secret fling');
		const keptBack = () => {
			for (const [name, input] of READS) expect(said(run(ai(), name, input)), `${name} ${JSON.stringify(input)}`).toBe(false);
			expect(since(ai(), from)).toEqual([]);
		};
		keptBack();
		deleteForGood('Secret fling two');
		expect(db.select().from(habit).where(eq(habit.accountId, me)).all().filter((h) => said(h.name))).toEqual([]);
		keptBack();
		for (const a of [app, all()]) expect(said(since(a, from))).toBe(true);
	});

	it('is read page by page, past what is kept back', () => {
		const from = last();
		for (let i = 0; i < 4; i++) {
			run(app, 'log_slip', { habit: 'Secret vice' });
			run(app, 'log_undo', { habit: 'Walking', clear: true });
			run(app, 'log_done', { habit: 'Walking' });
			setup([{ op: 'pin', habit: 'Secret vice', pinned: i % 2 === 0 }]);
		}
		const whole = since(ai(), from).map((e) => e.seq);
		expect(whole.length).toBeGreaterThanOrEqual(8);
		const paged: number[] = [];
		for (let page = since(ai(), from, 3); page.length; page = since(ai(), page.at(-1)!.seq, 3)) paged.push(...page.map((e) => e.seq));
		expect(paged).toEqual(whole);
	});
});

describe('once no habit is private any more', () => {
	let them: string;
	let self: Actor;
	let key: string;
	const other = () => actorForKey(key)!;
	const names = (a: Actor) => (run(a, 'describe').habits as Row[]).map((h) => h.name).sort();
	const types = (a: Actor) => (run(a, 'events') as { events: { type: string }[] }).events.map((e) => e.type);
	const change = (...changes: unknown[]) => run(self, 'setup', { changes, apply: true });

	beforeAll(async () => {
		them = await createAccount('private-gone', 'correct horse battery');
		saveSettings(them, { timeZone: 'UTC', dayStart: '00:00' });
		self = appActor(them);
		change({ op: 'add_habit', habit: { name: 'Secret vice', direction: 'break', private: true } });
		change({ op: 'add_habit', habit: { name: 'Sweets', direction: 'break' } });
		for (const h of ['Secret vice', 'Sweets']) run(self, 'log_slip', { habit: h });
		run(self, 'write_day_note', { date: new Date().toISOString().slice(0, 10), text: 'A day' });
		change({ op: 'stats', change: { op: 'board.add', name: 'Mine' } }, { op: 'stats', change: { op: 'card.save', where: { board: 'Mine' }, card: { source: 'slips', habits: ['Secret vice'], title: 'Secret vice count' } } });
		const k = createKey(them, { name: 'Backup', scopes: ['read', 'export'], habitIds: null });
		if ('error' in k) throw new Error('no key');
		key = k.secret;
		expect(() => exportJson(other())).toThrow(/private access/);
		change({ op: 'delete', habit: 'Secret vice' });
		sweep(Date.now() + KEEP_MS + 1000);
	});

	it('a full export for a key without private access holds nothing about the one deleted for good', () => {
		const file = exportJson(other());
		expect(leaks(file)).toEqual([]);
		expect(file.tables.event?.map((e) => e.type)).toEqual(['setup.applied', 'slip.logged', 'note.saved']);
		expect(file.counts.event).toBe(3);
		expect(leaks(exportJson(self))).toEqual(['Secret vice']);
	});

	it('restoring a backup, which forgets whose its events were, gives none of them away', () => {
		const before = types(other());
		importReplace(self, JSON.parse(JSON.stringify(exportJson(self))));
		expect(types(self).filter((t) => t === 'slip.logged')).toHaveLength(2);
		expect(types(other())).toEqual([...before, 'data.imported']);
	});

	it('the habits inside a private one stay private when it is deleted for good', () => {
		change(
			{ op: 'add_habit', key: 'g', habit: { name: 'Hidden group', direction: 'build', private: true, schedule: { kind: 'group', target: null, minimum: null } } },
			{ op: 'add_habit', key: 'in', habit: { name: 'Inner group', direction: 'build', parentId: 'g', schedule: { kind: 'group', target: null, minimum: null } } },
			{ op: 'add_habit', habit: { name: 'Inner walk', direction: 'build', parentId: 'in', schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] } } },
			{ op: 'add_habit', key: 'open', habit: { name: 'Open group', direction: 'build', schedule: { kind: 'group', target: null, minimum: null } } },
			{ op: 'add_habit', habit: { name: 'Open walk', direction: 'build', parentId: 'open', schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] } } }
		);
		expect(names(other())).toEqual(['Open group', 'Open walk', 'Sweets']);
		change({ op: 'delete', habit: 'Hidden group' }, { op: 'delete', habit: 'Open group' });
		sweep(Date.now() + KEEP_MS + 1000);
		expect(names(self)).toEqual(['Inner group', 'Inner walk', 'Open walk', 'Sweets']);
		expect(names(other())).toEqual(['Open walk', 'Sweets']);

		// The app's Stats, while these are hidden behind the passcode, has no card of one that is gone either.
		const cards = (locked: ReadonlySet<string>) => boardsWithout(them, getStats(them), statsContext(them, 'UTC', locked).P, locked).boards.flatMap((b) => b.cards.map((c) => c.title));
		expect(cards(new Set())).toContain('Secret vice count');
		expect(cards(privateHabitIds(them))).not.toContain('Secret vice count');
	});
});
