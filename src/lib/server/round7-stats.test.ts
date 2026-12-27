// Wrong numbers in Stats found by testing round 7, each as it was hit, against a real (in-memory) database: an extra only a
// Stretch day has doesn't undo a Target, a missed day is part of a before and after, a day logged short isn't a target met,
// a routine isn't counted next to its habits, and a log of several parts counts for each.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { settleAll, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays, weekStart } from '#lib/engine/dates.ts';
import { describeLog, partsUsed, pointsFor } from '#lib/stats/engine.ts';
import { autoTitle, statCtx } from '#lib/stats/catalog.ts';
import { catalogOf } from '#lib/stats/catalog-of.ts';
import { checkCard } from '#lib/rules/stats.ts';
import { compute } from './core/analysis';
import { makeCard, type StatCardInput } from '#lib/stats/model.ts';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import { getStats, statsContext } from './stats';
import { dayCounts } from './days';

let me: string;
let app: Actor;
let today: string;
const d = (n: number) => addDays(today, n);
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Record<string, unknown>;
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();

/** What a card reads: every value, oldest first. */
function read(card: StatCardInput) {
	const { P, ctx } = context();
	return pointsFor(makeCard(card), P, ctx, { from: d(-30), to: today })
		.sort((a, b) => a.date.localeCompare(b.date))
		.map((p) => p.value);
}
function context() {
	const { P } = statsContext(me, 'UTC');
	return { P, ctx: { today, boardRange: '30d', boardFilter: { areas: [], tags: [], habit: null, identity: null, direction: 'all' as const }, settings: getStats(me) } };
}
const share = (xs: number[]) => Math.round((100 * xs.reduce((a, b) => a + b, 0)) / xs.length);
const outcomes = (perLog: string, habits: string[] = []): StatCardInput => ({ what: { source: 'outcomes' }, perLog, filter: { habits } }) as StatCardInput;

/** A day of a habit, written as a log would leave it. */
function day(habitId: string, date: string, status: 'done' | 'missed' | 'skipped', values: { taskId: string; v: Record<string, unknown> }[] = [], more: Partial<typeof occurrence.$inferInsert> = {}) {
	const had = rowOn(habitId, date);
	const id = had?.id ?? randomUUID();
	if (had) db.update(occurrence).set({ status, ...more }).where(eq(occurrence.id, id)).run();
	else db.insert(occurrence).values({ id, habitId, date, status, ...more }).run();
	values.forEach((x, i) => db.insert(entry).values({ id: randomUUID(), occurrenceId: id, taskId: x.taskId, values: { _summary: true, ...x.v }, sortOrder: i }).run());
	return id;
}

const plain = { restTimerEnabled: false, restTimerSeconds: 90, tags: [], parts: [] };
/** A Task with one number a log. */
function task(name: string) {
	const m = randomUUID();
	return { id: saveTask(me, null, taskForm.parse({ ...plain, name, metrics: [{ id: m, name: 'Reps', type: 'count', repeats: false }] }))!, m };
}

/** A daily habit from `ago` days back. */
function habit(name: string, ago: number, slots: Record<string, unknown>[] = [], more: Record<string, unknown> = {}) {
	const v = randomUUID();
	const start = d(-ago);
	return { v, id: saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots }], schedule: { kind: 'interval', every: 1, start, variantId: v }, ...more }), today)! };
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('round7stats', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

describe('Target met', () => {
	it('leaves out an extra only a Stretch day has', () => {
		const bench = task('Bench press');
		const pull = task('Pull-up');
		const h = habit('Gym', 4, [
			{ id: randomUUID(), fillRule: null, sets: null, taskId: bench.id, targets: { [bench.m]: 8 } },
			{ id: randomUUID(), fillRule: null, sets: null, taskId: pull.id, targets: { [pull.m]: 8 }, stretchTargets: { [pull.m]: 10 }, fromLevel: 'stretch' }
		], { levels: { enabled: true, minimum: '', target: '', stretch: '' } });
		day(h.id, d(-4), 'done', [{ taskId: bench.id, v: { [bench.m]: 8 } }], { variantId: h.v });
		day(h.id, d(-3), 'done', [{ taskId: bench.id, v: { [bench.m]: 7 } }], { variantId: h.v });
		// The extra done short on a Stretch day doesn't take the Target away.
		day(h.id, d(-2), 'done', [{ taskId: bench.id, v: { [bench.m]: 9 } }, { taskId: pull.id, v: { [pull.m]: 5 } }], { variantId: h.v });
		expect(read(outcomes('targetMet', [h.id]))).toEqual([1, 0, 1]);
	});

	it('counts a day logged short and marked missed, and leaves one with nothing logged to Consistency', () => {
		const pills = task('Tablets');
		const h = habit('Taper', 4, [{ id: randomUUID(), fillRule: null, sets: null, taskId: pills.id, targets: { [pills.m]: 5 } }]);
		day(h.id, d(-4), 'done', [{ taskId: pills.id, v: { [pills.m]: 5 } }], { variantId: h.v });
		day(h.id, d(-3), 'missed', [{ taskId: pills.id, v: { [pills.m]: 4 } }], { variantId: h.v });
		day(h.id, d(-2), 'missed', [], { variantId: h.v });
		expect(read(outcomes('targetMet', [h.id]))).toEqual([1, 0]);
	});
});

describe('a missed day in the statistics tools', () => {
	let id: string;
	beforeAll(() => {
		id = habit('Meditate', 14).id;
		// Two missed of the first seven, none of the last seven.
		for (let n = 14; n >= 1; n--) day(id, d(-n), n === 10 || n === 8 ? 'missed' : 'done');
		settleAll(me, today);
	});

	it('is part of a before and after', () => {
		for (const measure of ['done', 'rate', undefined]) {
			const r = run('stats_compare', { measure: { source: 'outcomes', habits: [id], measure }, before: { from: d(-14), to: d(-8) }, after: { from: d(-7), to: d(-1) } });
			expect(r.reading).toMatch(/yes on 100% of days after \(.*n = 7\) vs 71\.43% before \(.*n = 7\)/);
		}
	});

	it('is a 0 in a description, by weekday and in a correlation', () => {
		const measure = { source: 'outcomes', habits: [id] };
		expect(run('stats_describe', { measure, days: 14 }).n).toBe(13);
		const c = run('correlate', { a: measure, b: { source: 'outcomes', habits: [id], measure: 'rate' }, from: d(-14), to: d(-1) }) as { result: { n: number; pearson: number } };
		expect([c.result.n, c.result.pearson]).toEqual([14, 1]);
	});

	it('reads as none for a habit missed every day, and a skipped day stays unknown', () => {
		const h = habit('Never', 6);
		for (let n = 6; n >= 2; n--) day(h.id, d(-n), 'missed');
		day(h.id, d(-1), 'skipped');
		const r = run('stats_describe', { measure: { source: 'outcomes', habits: [h.id] }, from: d(-6), to: d(-1) }) as { n: number; descriptives: { mean: number } };
		expect([r.n, r.descriptives.mean]).toEqual([5, 0]);
	});
});

describe('a weekly target that ended short', () => {
	it('is no weekday\'s miss', () => {
		const end = addDays(weekStart(today), -1);
		const start = addDays(end, -13);
		const v = randomUUID();
		const id = saveHabit(me, null, habitForm.parse({ name: 'Yoga', direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'frequency', times: 3, period: 'week', variantId: v } }), today)!;
		for (const n of [0, 2, 7]) day(id, addDays(start, n), 'done');
		settleAll(me, today);
		const missed = db.select().from(occurrence).where(and(eq(occurrence.habitId, id), eq(occurrence.status, 'missed'))).all().filter((o) => o.date <= end);
		expect(missed).toHaveLength(3);
		const measure = { source: 'outcomes', habits: [id], measure: 'rate' };
		const g = run('stats_groups', { measure, by: 'weekday', from: start, to: end }) as { reading: string; groups: { label: string; n: number; mean: number | null }[] };
		expect(g.reading).toMatch(/the same in every group/);
		expect(g.groups.filter((x) => x.n).map((x) => [x.label, x.n, x.mean])).toEqual([['Mon', 2, 100], ['Wed', 1, 100]]);
		const s = run('series', { ...measure, split: 'weekday', bucket: 'all', from: start, to: end }) as { series: { label: string; total: number }[] };
		expect(s.series.map((x) => [x.label, x.total])).toEqual([['Mon', 100], ['Wed', 100], ['Any day', 0]]);
	});
});

describe('a routine', () => {
	it('is not counted next to the habits inside it, unless it is picked', async () => {
		const other = await createAccount('round7routine', 'correct horse battery');
		saveSettings(other, { timeZone: 'UTC', dayStart: '00:00' });
		const was = me;
		me = other;
		try {
			const r = habit('Evening', 3);
			const inside = ['Dishes', 'Stretch'].map((name) => {
				const v = randomUUID();
				return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-3), variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'follow', variantId: v, on: null }, parentId: r.id }), today)!;
			});
			for (const id of inside) for (const n of [3, 2, 1]) day(id, d(-n), 'done');
			settleAll(me, today);
			expect(rowOn(r.id, d(-1))).toMatchObject({ status: 'done', rollup: { done: 2, total: 2 } });
			expect(read(outcomes('done'))).toHaveLength(6);
			expect(read(outcomes('rate'))).toHaveLength(6);
			// The same as the days block on Today.
			expect(Object.values(dayCounts(me, d(-3), d(-1))).reduce((a, [done]) => a + done, 0)).toBe(6);
			expect(read(outcomes('done', [r.id]))).toHaveLength(3);
		} finally {
			me = was;
		}
	});
});

describe('a log of several parts', () => {
	it('counts for each option it holds, and names them with their time', () => {
		const what = randomUUID();
		const min = randomUUID();
		const [anki, vocab, listen] = [randomUUID(), randomUUID(), randomUUID()];
		const t = saveTask(
			me,
			null,
			taskForm.parse({
				...plain,
				name: 'Spanish study',
				metrics: [
					{ id: min, name: 'Minutes', type: 'duration', unit: 'min', repeats: false },
					{ id: what, name: 'What', type: 'choice', several: true, repeats: false, choices: [{ id: anki, name: 'Anki' }, { id: vocab, name: 'Vocabulary' }, { id: listen, name: 'Listening' }] }
				]
			})
		)!;
		const h = habit('Spanish', 3, [{ id: randomUUID(), fillRule: null, sets: null, taskId: t }]);
		day(h.id, d(-3), 'done', [{ taskId: t, v: { [min]: 60, [what]: anki, _split: { [what]: { [anki]: 20, [vocab]: 20, [listen]: 20 } } } }], { variantId: h.v });
		day(h.id, d(-2), 'done', [{ taskId: t, v: { [min]: 25, [what]: vocab, _split: { [what]: { [anki]: 10.5, [vocab]: 14.5 } } } }], { variantId: h.v });
		day(h.id, d(-1), 'done', [{ taskId: t, v: { [min]: 15, [what]: vocab } }], { variantId: h.v });
		const { P, ctx } = context();
		const field = { what: { source: 'field', metrics: [what] }, perLog: 'option', overTime: 'count' };
		const ps = pointsFor(makeCard({ ...field, split: 'option' } as StatCardInput), P, ctx, { from: d(-5), to: today });
		const by = (label: string) => ps.filter((p) => p.series[0].label === label).length;
		expect([by('Anki'), by('Vocabulary'), by('Listening')]).toEqual([2, 3, 1]);
		// Split by anything else, a log is still one log.
		expect(pointsFor(makeCard({ ...field, split: 'habit' } as StatCardInput), P, ctx, { from: d(-5), to: today })).toHaveLength(3);
		const said = (P.logsByTask.get(t) ?? []).map((l) => describeLog(l, P));
		expect(said).toEqual(['60 min · Anki 20 · Vocabulary 20 · Listening 20', '25 min · Anki 10½ · Vocabulary 14½', '15 min · Vocabulary']);
		const rows = (run('values', { habits: [h.id], from: d(-3), to: d(-1) }).rows as { field: string; date: string; value: unknown; parts?: Record<string, number> }[]).filter((r) => r.field === 'What');
		expect(rows.find((r) => r.date === d(-2))).toMatchObject({ value: 'Vocabulary', parts: { Anki: 10.5, Vocabulary: 14.5 } });
		expect(rows.find((r) => r.date === d(-1))!.parts).toBeUndefined();
		// In a table each part is a row of its own.
		const { csv } = run('values', { habits: [h.id], from: d(-3), to: d(-1), format: 'csv' }) as { csv: string };
		const lines = csv.split('\n').filter((l) => l.startsWith('log:') && l.includes(d(-2))).map((l) => l.split(',').slice(10, 14).join(','));
		expect(lines).toEqual(['Minutes,duration,min,25', 'What,choice,,Vocabulary', 'What: Anki,part,min,10.5', 'What: Vocabulary,part,min,14.5']);

		// Its minutes by part: on a card, and one part alone in Insights, where a log without it had none.
		const mins = { what: { source: 'field', metrics: [min] }, perLog: 'value', overTime: 'sum', split: 'option' } as StatCardInput;
		const card = makeCard({ ...mins, look: { chart: 'breakdown' } });
		expect(checkCard(card, statCtx(card, catalogOf(P, { areas: [], identities: [] }))).filter((i) => i.severity === 'block')).toEqual([]);
		const totals: Record<string, number> = {};
		for (const p of pointsFor(makeCard(mins), P, ctx, { from: d(-5), to: today })) totals[p.series[0].label] = (totals[p.series[0].label] ?? 0) + p.value;
		expect(totals).toEqual({ Anki: 30.5, Vocabulary: 49.5, Listening: 20 });
		expect(autoTitle(makeCard({ ...mins, bucket: 'week', look: { chart: 'bars' } }), catalogOf(P, { areas: [], identities: [] }), [])).toBe('Spanish study: minutes per week by what');
		expect(partsUsed(P, P.metrics.get(min)!).map((p) => p.name)).toEqual(['Anki', 'Vocabulary', 'Listening']);
		const one = compute(app, P, { source: 'field', fields: [min], measure: 'value', combine: 'sum', part: 'anki', bucket: 'day', from: d(-3), to: d(-1) });
		expect(one.series[0].values).toEqual([20, 10.5, 0]);
		// A time no Choice shares out can't be split by one.
		const plainTime = makeCard({ ...mins, what: { source: 'field', metrics: [what] }, perLog: 'option', overTime: 'count' });
		expect(statCtx(plainTime, catalogOf(P, { areas: [], identities: [] })).parts).toBeNull();
	});
});
