// log_many: a value backfilled over days and several habits done at once, previewed in a rolled
// back transaction, applied all or nothing under one undo id, and put back by log_restore.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { habit, occurrence } from '../db/schema';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { userToday } from '../today';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, ActionError, type Actor } from './actor';
import { runAction } from './actions';
import { actorForKey, createKey } from './tokens';

let me: string;
let app: Actor;
let today: string;

type Row = Record<string, unknown>;
type Log = { habit: string; date: string; did?: string; value?: unknown; previous?: unknown; before: Row; after: Row; error?: string };
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Row;
const many = (entries: unknown[], more: Row = {}) => run('log_many', { entries, ...more }) as Row & { logs: Log[] };
const day = (back: number) => addDays(today, -back);
const occ = (name: string, date: string) => {
	const id = db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, name))).get()!.id;
	return db.select().from(occurrence).where(and(eq(occurrence.habitId, id), eq(occurrence.date, date))).get();
};
const grams = (date: string) => (run('values', { habits: ['Creatine'], fields: ['Grams'], from: date, to: date }).rows as Row[]).map((r) => r.value);
const fails = (fn: () => unknown, code: ActionError['code'], text?: RegExp) => {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(ActionError);
		expect((e as ActionError).code).toBe(code);
		if (text) expect((e as ActionError).message).toMatch(text);
		return;
	}
	throw new Error('expected a failure');
};
const backfill = () => ({ habit: 'Creatine', dates: [day(5), day(4), day(3), day(2), day(1)], field: 'Grams', value: 5, mode: 'set' });

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('many-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = userToday(me);
	const daily = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	run('setup', {
		apply: true,
		changes: [
			{ op: 'add_task', key: 'dose', task: { name: 'Creatine dose', metrics: [{ name: 'Grams', type: 'number', unit: 'g' }] } },
			{ op: 'add_habit', habit: { name: 'Creatine', startDate: day(6), schedule: daily, variants: [{ name: 'Creatine', slots: [{ taskId: 'dose', targets: { Grams: 5 } }] }] } },
			...['Vitamin D', 'Magnesium', 'Omega 3'].map((name) => ({ op: 'add_habit', habit: { name, startDate: day(6), schedule: daily } }))
		]
	});
	run('log_done', { habit: 'Creatine', date: day(1), how: 'mark' });
});

describe('log_many', () => {
	it('previews a backfill without saving it', () => {
		const p = many([backfill()]);
		expect(p.preview).toBe(true);
		expect(p.logs).toHaveLength(5);
		expect(p.logs[0]).toMatchObject({ habit: 'Creatine', date: day(5), did: 'value', value: 5, previous: null, after: { status: 'done', progress: '5 of 5 g' } });
		// The day already done keeps done, and gains its value.
		expect(p.logs[4]).toMatchObject({ before: { status: 'done', level: 'target' }, after: { status: 'done' } });
		expect(p.summary).toMatch(/5 logs: 5 would change/);
		expect(grams(day(5))).toEqual([]);
	});

	it('applies all of them under one undo id, and log_restore puts every day back, time included', () => {
		const was = occ('Creatine', day(1))!;
		const p = many([backfill()]);
		const r = many([backfill()], { apply: true, check: p.check });
		expect(r.undo).toEqual(expect.any(String));
		expect([day(5), day(3), day(1)].map(grams)).toEqual([[5], [5], [5]]);
		const back = run('log_restore', { undo: r.undo }) as { restored: { date: string; now: Row }[]; kept: string[] };
		expect(back.restored).toHaveLength(5);
		expect(back.kept).toEqual([]);
		expect([day(5), day(1)].map(grams)).toEqual([[], []]);
		const now = occ('Creatine', day(1))!;
		expect([now.status, now.level, now.finishedAt?.getTime()]).toEqual([was.status, was.level, was.finishedAt?.getTime()]);
		fails(() => run('log_restore', { undo: r.undo }), 'conflict', /already/);
	});

	it('is not put back by a key that sees only some of the habits', () => {
		const r = many([{ habit: 'Vitamin D' }, { habit: 'Magnesium' }], { apply: true });
		const only = db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, 'Vitamin D'))).get()!.id;
		const made = createKey(me, { name: 'One', scopes: ['read', 'log'], habitIds: [only] });
		if ('error' in made) throw new Error(made.error);
		fails(() => runAction(actorForKey(made.secret)!, 'log_restore', { undo: r.undo }), 'not_found');
		expect(run('log_restore', { undo: r.undo }).restored).toHaveLength(2);
	});

	it('marks several habits done at once, and keeps a day logged again since when putting back', () => {
		const r = many([{ habit: 'Vitamin D' }, { habit: 'Magnesium' }, { habit: 'Omega 3' }], { apply: true });
		expect(r.logs.map((l) => [l.habit, l.before.status, l.after.status])).toEqual([
			['Vitamin D', 'none', 'done'],
			['Magnesium', 'none', 'done'],
			['Omega 3', 'none', 'done']
		]);
		run('log_undo', { habit: 'Magnesium' });
		const back = run('log_restore', { undo: r.undo }) as { restored: { habit: string }[]; kept: string[] };
		expect(back.restored.map((x) => x.habit)).toEqual(['Vitamin D', 'Omega 3']);
		expect(back.kept).toEqual([expect.stringMatching(/^Magnesium on .+: logged again since/)]);
	});

	it('says which entries cannot be logged, and saves none of them when applied', () => {
		const entries = [
			{ habit: 'Creatine', date: day(2), field: 'Grams', value: 4, mode: 'set' },
			{ habit: 'Creatine', date: day(3), field: 'Milligrams', value: 4 }
		];
		const p = many(entries);
		expect(p.logs[1].error).toMatch(/No field called “Milligrams”/);
		expect(p.summary).toMatch(/1 can't be logged/);
		fails(() => many(entries, { apply: true }), 'not_found', /^Entry 2 \(Creatine, .+\): No field called/);
		expect(grams(day(2))).toEqual([]);
	});

	it('refuses an apply whose check no longer matches', () => {
		const p = many([{ habit: 'Creatine', date: day(4), field: 'Grams', value: 3 }]);
		run('log_value', { habit: 'Creatine', date: day(4), field: 'Grams', value: 1 });
		fails(() => many([{ habit: 'Creatine', date: day(4), field: 'Grams', value: 3 }], { apply: true, check: p.check }), 'conflict');
	});
});
