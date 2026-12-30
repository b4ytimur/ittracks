// A drop set, against a real (in-memory) database: it is part of its set wherever sets are counted, compared or listed,
// and what it adds up to counts.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { sameAsLast, userToday } from './today';
import { listHabits, saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { NOTE } from '#lib/row-note.ts';
import { KIND } from '#lib/set-kind.ts';
import { FAILURE } from '#lib/to-failure.ts';
import { computeCard, describeLog, prepare, targetMetOfLog, taskValue, type Ctx } from '#lib/stats/engine.ts';
import { makeCard, perLogOf } from '#lib/stats/model.ts';
import { seedMeasures } from '#lib/stats/seed.ts';
import { appActor, type Actor } from './core/actor';
import { buildDay, occurrenceFor } from './core/day';
import { runAction } from './core/actions';
import { levelReached } from './progress';
import { loadDataset, recapFor } from './stats';
import { loadJournal } from './journal';
import { loadPrint } from './print';
import { actions } from '../../routes/(app)/log/[id]/+page.server';

let me: string;
let app: Actor;
let today: string;
const [kg, reps, v, slot] = Array.from({ length: 4 }, () => randomUUID());
let taskId: string;
let habitId: string;
const d = (n: number) => addDays(today, n);
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Record<string, unknown>;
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
const set = (w: number, r: number, more: object = {}) => ({ [kg]: w, [reps]: r, ...more });
const drop = (w: number, r: number, more: object = {}) => set(w, r, { [KIND]: 'drop', ...more });

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('set-kind', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
	taskId = saveTask(me, null, taskForm.parse({ name: 'Squat', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: kg, name: 'Weight', type: 'number', unit: 'kg', repeats: true }, { id: reps, name: 'Reps', type: 'count', repeats: true, times: true }], parts: [] }))!;
	habitId = saveHabit(
		me,
		null,
		habitForm.parse({ name: 'Legs', direction: 'build', startDate: d(-20), levels: { enabled: true }, variants: [{ id: v, name: 'Main', slots: [{ id: slot, taskId, fillRule: null, sets: 3, targets: { [reps]: 8 }, minSets: 2, minTargets: { [reps]: 8 } }] }], schedule: { kind: 'interval', every: 1, start: d(-20), variantId: v } }),
		today
	)!;
	await save(d(-2), [set(60, 8), set(60, 8), drop(50, 10, { [NOTE]: 'Grip gave out' })]);
});

describe('a drop set', () => {
	it('is saved in its place, and refused when its kind is none', async () => {
		expect(saved(d(-2))).toEqual([set(60, 8), set(60, 8), drop(50, 10, { [NOTE]: 'Grip gave out' })]);
		expect(await save(d(-3), [set(60, 8, { [KIND]: 3 })])).toMatchObject({ status: 400 });
	});
	it('is no set more: not for the level, the target, the count or the best, but its kilos count', () => {
		// Two sets and a drop are the Minimum's two sets, not the Target's three.
		expect(levelReached(logOn(d(-2)))).toBe('minimum');
		const P = prepare(loadDataset(me));
		const log = P.logs.find((l) => l.occ.date === d(-2))!;
		const ctx = { today, settings: { measures: seedMeasures(P.ds.metrics) } } as unknown as Ctx;
		expect(targetMetOfLog(log, P)).toBe(0.5);
		expect(taskValue('sets', log, P, ctx)).toBe(2);
		const volume = ctx.settings.measures.find((m) => m.name === 'Volume')!;
		expect(taskValue(perLogOf(volume), log, P, ctx)).toBe(60 * 8 * 2 + 50 * 10);
	});
	it('is said with its set, and is never the best', () => {
		expect(recapFor(me, [taskId], logOn(today), today)[taskId]).toMatchObject({ text: '60 kg × 8, 60 kg × 8 ↓ 50 kg × 10', best: '60 kg × 8' });
	});
	it('keeps its set’s number where sets are listed', () => {
		const range = { from: d(-2), to: d(-2) };
		const rows = run('values', range).rows as { set: number; kind?: string; field: string; value: unknown }[];
		expect(rows.filter((r) => r.field === 'Weight').map((r) => [r.set, r.kind ?? null, r.value])).toEqual([[1, null, 60], [2, null, 60], [2, 'drop', 50]]);
		expect(run('search_notes', { query: 'grip' }).rows).toMatchObject([{ title: 'Legs · Squat, set 2, drop' }]);
		expect(loadJournal(me, range)[0].items).toMatchObject([{ title: 'Legs · Squat, set 2, drop' }]);
		expect(loadPrint(app, listHabits(me), { ...range, notes: true })[0].days[0].note).toBe('Squat, set 2, drop: Grip gave out');
	});
	it('goes along with Same as last, without its note', () => {
		expect(sameAsLast(logOn(d(-1)))).toBe('done');
		expect(saved(d(-1))).toEqual([set(60, 8), set(60, 8), drop(50, 10)]);
	});
	it('is logged by log_task, and needs a set before it', () => {
		const log = (sets: object[], more: object = {}) => run('log_task', { habit: 'Legs', task: 'Squat', sets, ...more });
		expect(log([{ Weight: 62.5, Reps: 8 }, { Weight: 50, Reps: 9, kind: 'drop', note: 'Slow' }, { Weight: 62.5, Reps: 7 }])).toMatchObject({ sets: 2 });
		expect(saved(today)).toEqual([set(62.5, 8), drop(50, 9, { [NOTE]: 'Slow' }), set(62.5, 7)]);
		// Done again without the drop, its note doesn't go to the second set.
		log([{ Weight: 65, Reps: 8 }, { Weight: 65, Reps: 7 }]);
		expect(saved(today)).toEqual([set(65, 8), set(65, 7)]);
		expect(() => log([{ Weight: 50, Reps: 9, kind: 'drop' }])).toThrow(/right before it, and there is none/);
		expect(() => log([{ Weight: 60, Reps: 8 }, { Weight: 50, Reps: 9, kind: 'super' }])).toThrow(/one of "drop", "pause", "warmup"/);
		log([{ Weight: 50, Reps: 9, kind: 'drop' }], { replace: false });
		expect(saved(today).at(-1)).toEqual(drop(50, 9));
	});
});

describe('a warm-up and a set to failure', () => {
	const warm = (w: number, r: number) => set(w, r, { [KIND]: 'warmup' });
	const day = () => d(-6);
	it('are saved with the log; the warm-up counts nowhere', async () => {
		await save(day(), [warm(200, 12), set(60, 8), set(60, 6, { [FAILURE]: true })]);
		expect(saved(day())).toEqual([warm(200, 12), set(60, 8), set(60, 6, { [FAILURE]: true })]);
		expect(await save(d(-7), [set(60, 8, { [FAILURE]: 'yes' })])).toMatchObject({ status: 400 });
		const P = prepare(loadDataset(me));
		const log = P.logs.find((l) => l.occ.date === day())!;
		const ctx = { today, settings: { measures: seedMeasures(P.ds.metrics) } } as unknown as Ctx;
		expect(taskValue('sets', log, P, ctx)).toBe(2);
		for (const [name, value] of [['Volume', 60 * 14], ['Best weight', 60]] as const) {
			const m = ctx.settings.measures.find((x) => x.name === name);
			if (m) expect(taskValue(perLogOf(m), log, P, ctx)).toBe(value);
		}
		expect(describeLog(log, P)).toBe('warm-up 200 kg × 12, 60 kg × 8, 60 kg × 6 to failure');
		expect(recapFor(me, [taskId], logOn(d(-5)), d(-5))[taskId].best).not.toMatch('200');
		// What the Task's page reads its last time from: the same without the warm-up, only where there is one.
		const { sessions } = computeCard(makeCard({ what: { source: 'task', taskId }, perLog: 'sets', range: 'all', look: { chart: 'sessions', top: 20 } }), P, { ...ctx, boardRange: '30d', boardFilter: { areas: [], tags: [], habit: null, identity: null, direction: 'all' } });
		expect(sessions!.filter((s) => s.counted).map((s) => [s.date, s.counted])).toEqual([[day(), '60 kg × 8, 6 to failure']]);
	});
	it('are said where sets are listed', () => {
		const range = { from: day(), to: day() };
		const rows = (run('values', range).rows as { set: number; kind?: string; failure?: true; field: string }[]).filter((r) => r.field === 'Weight');
		expect(rows.map((r) => [r.set, r.kind ?? null, r.failure ?? false])).toEqual([[1, 'warmup', false], [1, null, false], [2, null, true]]);
		const { csv } = run('values', { ...range, format: 'csv' }) as { csv: string };
		expect(csv.split('\n').slice(1).map((x) => x.split(',').slice(-3).join('|'))).toEqual(['warmup||', 'warmup||', '||', '||', '||true', '||true']);
	});
	it('go along with Same as last: the warm-up, not how a set went', () => {
		expect(sameAsLast(logOn(d(-5)))).toBe('done');
		expect(saved(d(-5))).toEqual([warm(200, 12), set(60, 8), set(60, 6)]);
	});
	it('are logged by log_task, the warm-up first', () => {
		const log = (sets: object[], more: object = {}) => run('log_task', { habit: 'Legs', task: 'Squat', date: d(-4), sets, ...more });
		expect(log([{ Weight: 30, Reps: 10, kind: 'warmup' }, { Weight: 60, Reps: 8 }, { Weight: 60, Reps: 5, failure: true }])).toMatchObject({ sets: 2 });
		expect(saved(d(-4))).toEqual([warm(30, 10), set(60, 8), set(60, 5, { [FAILURE]: true })]);
		// Done again without a word on it, it still went to failure; a word takes it back.
		log([{ Weight: 60, Reps: 8 }, { Weight: 60, Reps: 6 }]);
		expect(saved(d(-4))).toEqual([set(60, 8), set(60, 6, { [FAILURE]: true })]);
		log([{ Weight: 60, Reps: 8 }, { Weight: 60, Reps: 6, failure: false }]);
		expect(saved(d(-4))).toEqual([set(60, 8), set(60, 6)]);
		expect(() => log([{ Weight: 30, Reps: 8, kind: 'warmup' }, { Weight: 25, Reps: 8, kind: 'drop' }])).toThrow(/there is none/);
		expect(() => log([{ Weight: 60, Reps: 8, failure: 'yes' }])).toThrow(/true or false/);
	});
});
