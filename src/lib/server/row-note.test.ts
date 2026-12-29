// A note on one set, against a real (in-memory) database: it is saved with its set, comes back as last time's, is found
// where notes are read, never copied into another day, and never told to a key without notes access.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { canRepeat, lastEntries, sameAsLast, userToday } from './today';
import { listHabits, saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { NOTE, NOTE_MOST } from '#lib/row-note.ts';
import { appActor, type Actor } from './core/actor';
import { buildDay, occurrenceFor } from './core/day';
import { runAction } from './core/actions';
import { exportJson } from './core/export';
import { limitDataset } from './core/limit';
import { loadDataset } from './stats';
import { loadJournal } from './journal';
import { loadPrint } from './print';
import { actions } from '../../routes/(app)/log/[id]/+page.server';

let me: string;
let app: Actor;
let blind: Actor;
let today: string;
const [kg, reps, v, slot] = Array.from({ length: 4 }, () => randomUUID());
let taskId: string;
let habitId: string;
const d = (n: number) => addDays(today, n);
const run = (a: Actor, name: string, input: unknown = {}) => runAction(a, name, input) as Record<string, unknown>;
const logOn = (date: string) => occurrenceFor(app, buildDay(app, habitId, date)).id;
const saved = (date: string) => {
	const o = db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();
	return o ? db.select({ values: entry.values }).from(entry).where(eq(entry.occurrenceId, o.id)).orderBy(asc(entry.sortOrder)).all().map((e) => e.values) : [];
};
async function save(date: string, sets: Record<string, unknown>[]) {
	const body = new FormData();
	body.set('payload', JSON.stringify({ finish: true, stay: true, notes: '', entries: sets.map((values) => ({ taskId, path: slot, values })) }));
	const e = { request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, params: { id: logOn(date) }, cookies: { get: () => undefined } };
	return (await (actions.save as unknown as (e: unknown) => Promise<unknown>)(e)) as { status?: number | string };
}
const set = (w: number, r: number, note?: string) => ({ [kg]: w, [reps]: r, ...(note === undefined ? {} : { [NOTE]: note }) });

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('row-note', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
	blind = { ...app, scopes: new Set([...app.scopes].filter((s) => s !== 'notes')) };
	taskId = saveTask(me, null, taskForm.parse({ name: 'Squat', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: kg, name: 'Weight', type: 'number', unit: 'kg', repeats: true }, { id: reps, name: 'Reps', type: 'count', repeats: true }], parts: [] }))!;
	habitId = saveHabit(
		me,
		null,
		habitForm.parse({ name: 'Legs', direction: 'build', startDate: d(-20), variants: [{ id: v, name: 'Main', slots: [{ id: slot, taskId, fillRule: null, sets: 2 }] }], schedule: { kind: 'interval', every: 1, start: d(-20), variantId: v } }),
		today
	)!;
	await save(d(-2), [set(60, 8), set(60, 7, 'Left heel came up')]);
});

describe('a note on a set', () => {
	it('is saved with its set, and refused when it is no note', async () => {
		expect(saved(d(-2))).toEqual([set(60, 8), set(60, 7, 'Left heel came up')]);
		expect(await save(d(-3), [set(60, 8, 'x'.repeat(NOTE_MOST + 1))])).toMatchObject({ status: 400 });
		expect(saved(d(-3))).toEqual([]);
	});
	it('comes back next time, and is not copied into the next log', () => {
		const next = logOn(d(-1));
		expect(lastEntries(taskId, next, slot)[1]).toEqual(set(60, 7, 'Left heel came up'));
		expect(canRepeat(habitId, { id: next, date: d(-1), variantId: v })).toBe(true);
		expect(sameAsLast(next)).toBe('done');
		expect(saved(d(-1))).toEqual([set(60, 8), set(60, 7)]);
	});
	it('is read where notes are: values, search, the journal and the printed page', () => {
		const range = { from: d(-2), to: d(-2) };
		const rows = (a: Actor) => (run(a, 'values', range).rows as { task: string; set: number; field: string; value: unknown }[]).filter((r) => r.field === 'Note');
		expect(rows(app)).toMatchObject([{ task: 'Squat', set: 2, value: 'Left heel came up' }]);
		expect(rows(blind)).toEqual([]);
		expect((run(app, 'search_notes', { query: 'heel' }).rows as object[])).toMatchObject([{ kind: 'set note', title: 'Legs · Squat, set 2', date: d(-2) }]);
		expect(loadJournal(me, range)[0].items).toMatchObject([{ title: 'Legs · Squat, set 2', text: 'Left heel came up' }]);
		const page = (notes: boolean) => loadPrint(app, listHabits(me), { ...range, notes })[0];
		expect(page(true).days[0].note).toBe('Squat, set 2: Left heel came up');
		expect(JSON.stringify(page(false))).not.toContain('heel');
		expect(page(true).columns).toEqual(page(false).columns);
	});
	it('stays out of what is told without notes access', () => {
		expect(JSON.stringify(exportJson(app))).toContain('Left heel');
		expect(JSON.stringify(exportJson(blind))).not.toContain('Left heel');
		const ds = loadDataset(me);
		expect(JSON.stringify(ds.entries)).toContain('Left heel');
		expect(JSON.stringify(limitDataset(blind, ds).entries)).not.toContain('Left heel');
	});
	it('is written by log_task, kept when its set is done again, and taken away by an empty one', () => {
		const log = (a: Actor, sets: object[], more: object = {}) => run(a, 'log_task', { habit: 'Legs', task: 'Squat', sets, ...more });
		log(app, [{ Weight: 62.5, Reps: 8, note: 'Seat at 4' }, { Weight: 62.5, Reps: 7 }]);
		expect(saved(today)).toEqual([set(62.5, 8, 'Seat at 4'), set(62.5, 7)]);
		log(blind, [{ Weight: 65, Reps: 8 }, { Weight: 65, Reps: 6 }]);
		expect(saved(today)).toEqual([set(65, 8, 'Seat at 4'), set(65, 6)]);
		log(app, [{ Weight: 60, Reps: 10 }], { replace: false });
		expect(saved(today).map((x) => x[NOTE])).toEqual(['Seat at 4', undefined, undefined]);
		expect(() => log(blind, [{ Weight: 65, Reps: 8, note: 'x' }])).toThrow(/notes/);
		expect(() => log(app, [{ note: 'x' }])).toThrow(/sent with that set's values/);
		log(app, [{ Weight: 65, Reps: 8, note: '' }]);
		expect(saved(today)).toEqual([set(65, 8)]);
	});
});
