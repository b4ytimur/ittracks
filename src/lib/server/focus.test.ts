// The focus timer's minutes on a log (progress.ts addMinutes, core/log.ts focusOcc), against a real (in-memory)
// database: they add up in the log's time field, in its own unit; reaching the field's target finishes the log and
// an Undo below it reopens it; a log without a time field takes none.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, event, metric, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { focusOcc } from './core/log';
import { addMinutes, letSeveral, plusOne, timedFor } from './progress';
import { convertMetricValues } from './history';
import { timeField, type ProgressSlot } from '#lib/engine/progress.ts';

let me: string;
let app: Actor;
let today: string;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('focus', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

type Field = { name: string; type: string; unit?: string; repeats?: boolean; target?: number; choices?: string[]; several?: boolean; scores?: number[] };

/** A daily habit of one Task with these fields, and today's log for it (from Today). */
function habitWith(name: string, fields: Field[], parts: { kind: 'step'; id: string; name: string }[] = []) {
	const ids = fields.map(() => randomUUID());
	const taskId = saveTask(
		me,
		null,
		taskForm.parse({
			name: `${name} task`,
			restTimerEnabled: false,
			restTimerSeconds: 90,
			tags: [],
			metrics: fields.map((f, i) => ({
				id: ids[i],
				name: f.name,
				type: f.type,
				unit: f.unit ?? '',
				repeats: f.repeats ?? false,
				several: f.several ?? false,
				choices: (f.choices ?? []).map((name) => ({ id: randomUUID(), name })),
				scores: {}
			})),
			parts
		})
	)!;
	const targets = Object.fromEntries(fields.flatMap((f, i) => (f.target ? [[ids[i], f.target]] : [])));
	const v = randomUUID();
	const start = addDays(today, -3);
	const habitId = saveHabit(
		me,
		null,
		habitForm.parse({ name, direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId, fillRule: null, sets: null, targets }] }], schedule: { kind: 'interval', every: 1, start, variantId: v } }),
		today
	)!;
	const item = loadToday(me, today).build.find((b) => b.habitId === habitId)!;
	const options = (i: number) => db.select({ c: metric.choices }).from(metric).where(eq(metric.id, ids[i])).get()!.c!.map((o) => o.id);
	if (fields.some((f) => f.scores))
		fields.forEach((f, i) => f.scores && db.update(metric).set({ scores: Object.fromEntries(options(i).map((id, k) => [id, f.scores![k]])) }).where(eq(metric.id, ids[i])).run());
	return { habitId, taskId, ids, options, occ: () => db.select().from(occurrence).where(eq(occurrence.id, item.occurrence!.id)).get()!, item };
}
const summaryOf = (occId: string, taskId: string) => db.select().from(entry).where(and(eq(entry.occurrenceId, occId), eq(entry.taskId, taskId))).get()?.values;

describe('timeField', () => {
	const slot = (path: string, metrics: ProgressSlot['metrics'], targets: Record<string, number> = {}, kids = 0): ProgressSlot => ({ path, taskId: path, metrics, kids, targets });
	const time = { id: 't', name: 'Time', type: 'duration', unit: 'min', repeats: false, step: null };
	it('is the one time field of a log of one Task, with its target when that is what the log counts toward', () => {
		expect(timeField([slot('a', [time], { t: 20 })])).toMatchObject({ metric: { id: 't' }, target: 20 });
		expect(timeField([slot('a', [time])])).toMatchObject({ metric: { id: 't' }, target: null });
	});
	it('takes steps inside the Task, with no target to finish', () => {
		expect(timeField([slot('a', [time], { t: 20 }, 2), slot('a/x', []), slot('a/y', [])])).toMatchObject({ metric: { id: 't' }, target: null });
	});
	it('is none for two Tasks, two time fields, sets of time, or none at all', () => {
		expect(timeField([slot('a', [time]), slot('b', [time])])).toBeNull();
		expect(timeField([slot('a', [time, { ...time, id: 'u' }])])).toBeNull();
		expect(timeField([slot('a', [{ ...time, repeats: true }])])).toBeNull();
		expect(timeField([slot('a', [{ ...time, type: 'count' }])])).toBeNull();
	});
});

describe('the focus timer’s minutes on a log', () => {
	it('add up toward the target, finish the log there, and an Undo below it reopens it', () => {
		const h = habitWith('Reading', [{ name: 'Time', type: 'duration', unit: 'min', target: 30 }]);
		expect(h.item.timed).toMatchObject({ value: 0, target: 30, unit: 'min', done: false });
		// The field and its Task, which a log page puts Focus on this under, are the ones the minutes go to.
		const first = addMinutes(h.occ().id, 25, today);
		expect(first).toMatchObject({ value: 25, target: 30, unit: 'min', done: false, added: 25, metricId: h.item.timed!.metricId, taskId: h.item.timed!.taskId });
		expect(h.occ().status).toBe('due');
		expect(addMinutes(h.occ().id, 25, today)).toMatchObject({ value: 50, done: true });
		expect(h.occ().status).toBe('done');
		// Past the target every minute still counts.
		expect(addMinutes(h.occ().id, 5, today)).toMatchObject({ value: 55, done: true });
		expect(addMinutes(h.occ().id, -30, today)).toMatchObject({ value: 25, done: false, added: -30 });
		expect(h.occ().status).toBe('due');
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 25, _summary: true });
	});

	it('go into the field in its own unit', () => {
		const s = habitWith('Plank', [{ name: 'Hold', type: 'duration', unit: 's', target: 600 }]);
		expect(addMinutes(s.occ().id, 2, today)).toMatchObject({ value: 120, unit: 's', added: 120 });
		const h = habitWith('Study', [{ name: 'Time', type: 'duration', unit: 'h', target: 2 }]);
		expect(addMinutes(h.occ().id, 30, today)).toMatchObject({ value: 0.5, unit: 'h' });
		// A time field with no unit is in minutes.
		const m = habitWith('Walk', [{ name: 'Time', type: 'duration' }]);
		expect(addMinutes(m.occ().id, 10, today)).toMatchObject({ value: 10, unit: 'min', target: null });
	});

	it('only add up where the time is not what the log counts toward, and never take it below nothing', () => {
		const h = habitWith('Piano', [{ name: 'Pieces', type: 'count', target: 3 }, { name: 'Time', type: 'duration', unit: 'min' }]);
		expect(h.item.timed).toMatchObject({ target: null });
		expect(addMinutes(h.occ().id, 25, today)).toMatchObject({ value: 25, target: null, done: false });
		expect(h.occ().status).toBe('due');
		expect(addMinutes(h.occ().id, -40, today)).toMatchObject({ value: 0, added: -25 });
		// The count's +1 still works beside it, and keeps the time.
		expect(plusOne(h.occ().id, 1, today)).toMatchObject({ value: 1, target: 3 });
		// Time taken back to nothing is not logged, rather than 0.
		expect(summaryOf(h.occ().id, h.taskId)).not.toHaveProperty(h.ids[1]);
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 1 });
	});

	it('go on the Task of a habit with steps inside it', () => {
		const h = habitWith('Spanish', [{ name: 'Study time', type: 'duration', unit: 'min', target: 20 }], [{ kind: 'step', id: randomUUID(), name: 'Anki' }]);
		expect(h.item.timed).toMatchObject({ value: 0, target: null, unit: 'min' });
		expect(addMinutes(h.occ().id, 25, today)).toMatchObject({ value: 25, done: false });
		expect(timedFor([h.occ()], me).get(h.occ().id)).toMatchObject({ value: 25 });
	});

	it('are refused by a log without a time field, or one whose unit is not a time', () => {
		const n = habitWith('Water', [{ name: 'Glasses', type: 'count', target: 8 }]);
		expect(n.item.timed).toBeNull();
		expect(addMinutes(n.occ().id, 25, today)).toBeNull();
		const p = habitWith('Pomodoros', [{ name: 'Blocks', type: 'duration', unit: 'blocks' }]);
		expect(p.item.timed).toBeNull();
		expect(addMinutes(p.occ().id, 25, today)).toBeNull();
	});

	it('are logged as events, and finishing says so', () => {
		const h = habitWith('Writing', [{ name: 'Time', type: 'duration', unit: 'min', target: 20 }]);
		const before = db.select().from(event).where(eq(event.accountId, me)).all().length;
		focusOcc(app, h.occ(), 25);
		focusOcc(app, h.occ(), -25);
		const after = db.select().from(event).where(eq(event.accountId, me)).all().slice(before);
		expect(after.map((e) => e.type)).toEqual(['value.logged', 'occurrence.done', 'value.logged', 'occurrence.reopened']);
		expect(after[0].data).toMatchObject({ value: 25, total: 25, how: 'focus' });
	});
});

describe('the parts of a log’s time', () => {
	const study = (several = true) =>
		habitWith('Study', [
			{ name: 'Minutes', type: 'duration', unit: 'min', target: 15 },
			{ name: 'What', type: 'choice', choices: ['Anki', 'Vocabulary', 'Listening'], several },
			{ name: 'How it went', type: 'choice', choices: ['Easy', 'OK', 'Hard'], scores: [1, 2, 3] }
		]);

	it('are the options of the Choice that picks several, with what each holds', () => {
		const h = study();
		const [anki, vocab] = h.options(1);
		expect(h.item.timed?.parts).toMatchObject({ metricId: h.ids[1], name: 'What', split: {} });
		expect(h.item.timed?.parts?.options.map((o) => o.name)).toEqual(['Anki', 'Vocabulary', 'Listening']);
		const r = addMinutes(h.occ().id, 25, today, { [anki]: 10.5, [vocab]: 14.5 });
		expect(r).toMatchObject({ value: 25, done: true, parts: { split: { [anki]: 10.5, [vocab]: 14.5 } } });
		// The Choice keeps one value, the part with the most time; each part's time sits beside it.
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 25, [h.ids[1]]: vocab, _split: { [h.ids[1]]: { [anki]: 10.5, [vocab]: 14.5 } } });
		addMinutes(h.occ().id, 12, today, { [anki]: 9 });
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 37, [h.ids[1]]: anki, _split: { [h.ids[1]]: { [anki]: 19.5, [vocab]: 14.5 } } });
		expect(timedFor([h.occ()], me).get(h.occ().id)?.parts?.split).toEqual({ [anki]: 19.5, [vocab]: 14.5 });
	});

	it('come off with an Undo, and a part with nothing left leaves the log', () => {
		const h = study();
		const [anki, vocab] = h.options(1);
		addMinutes(h.occ().id, 10, today, { [anki]: 10 });
		addMinutes(h.occ().id, 20, today, { [vocab]: 20 });
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[1]]: vocab });
		addMinutes(h.occ().id, -20, today, { [vocab]: -20 });
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 10, [h.ids[1]]: anki, _split: { [h.ids[1]]: { [anki]: 10 } } });
		addMinutes(h.occ().id, -10, today, { [anki]: -10 });
		// Nothing else was in the log, so it is as before the first minute.
		expect(summaryOf(h.occ().id, h.taskId)).toBeUndefined();
	});

	it('never hold more than the time once a round is undone, whichever part its minutes were moved to', () => {
		const h = study();
		const [anki, vocab] = h.options(1);
		addMinutes(h.occ().id, 5, today, { [anki]: 5 });
		// Moved to another part on the log page, then the round is undone.
		const e = db.select().from(entry).where(eq(entry.occurrenceId, h.occ().id)).get()!;
		db.update(entry).set({ values: { ...e.values, [h.ids[1]]: vocab, _split: { [h.ids[1]]: { [vocab]: 5 } } } }).where(eq(entry.id, e.id)).run();
		addMinutes(h.occ().id, -3, today, { [anki]: -3 });
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 2, [h.ids[1]]: vocab, _split: { [h.ids[1]]: { [vocab]: 2 } } });
	});
	it('keep a part picked by hand, and leave time no part had not split', () => {
		const h = study();
		const [anki, vocab, listening] = h.options(1);
		addMinutes(h.occ().id, 5, today);
		expect(summaryOf(h.occ().id, h.taskId)?._split).toBeUndefined();
		db.update(entry).set({ values: { ...summaryOf(h.occ().id, h.taskId)!, [h.ids[1]]: listening } }).where(and(eq(entry.occurrenceId, h.occ().id), eq(entry.taskId, h.taskId))).run();
		// "_" (not split) and an option the field doesn't have stay out of the parts.
		addMinutes(h.occ().id, 10, today, { [vocab]: 4, _: 3, [randomUUID()]: 3 });
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 15, [h.ids[1]]: vocab, _split: { [h.ids[1]]: { [listening]: 0, [vocab]: 4 } } });
		expect(anki).toBeTruthy();
	});

	it('are offered for a Choice of one option until it picks several, never for one with numbers', () => {
		const h = study(false);
		// A Choice with a number for each option (How it went) is a rating, not something time goes to.
		expect(timedFor([h.occ()], me).get(h.occ().id)).toMatchObject({ parts: null, splitBy: [{ metricId: h.ids[1], name: 'What' }] });
		// Minutes for parts of a Choice that picks one stay not split.
		const [anki] = h.options(1);
		addMinutes(h.occ().id, 10, today, { [anki]: 10 });
		expect(summaryOf(h.occ().id, h.taskId)?._split).toBeUndefined();
		expect(letSeveral(h.occ(), me, h.ids[2])).toBeNull();
		expect(letSeveral(h.occ(), me, h.ids[1])).toMatchObject({ parts: { metricId: h.ids[1] }, splitBy: [] });
		const rated = habitWith('Run', [
			{ name: 'Minutes', type: 'duration', unit: 'min' },
			{ name: 'Effort', type: 'choice', choices: ['Low', 'High'], scores: [1, 2] }
		]);
		expect(timedFor([rated.occ()], me).get(rated.occ().id)).toMatchObject({ parts: null, splitBy: [] });
	});

	it('go into the field in its own unit', () => {
		const h = habitWith('Practice', [
			{ name: 'Time', type: 'duration', unit: 'h' },
			{ name: 'What', type: 'choice', choices: ['Scales', 'Pieces'], several: true }
		]);
		const [scales, pieces] = h.options(1);
		addMinutes(h.occ().id, 60, today, { [scales]: 15, [pieces]: 45 });
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 1, _split: { [h.ids[1]]: { [scales]: 0.25, [pieces]: 0.75 } } });
	});

	it('are converted with the time when its unit changes', () => {
		const h = study();
		const three = h.options(1);
		addMinutes(h.occ().id, 60, today, Object.fromEntries(three.map((id) => [id, 20])));
		db.transaction((tx) => convertMetricValues(tx, me, h.taskId, h.ids[0], 1 / 60));
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 1, _split: { [h.ids[1]]: Object.fromEntries(three.map((id) => [id, 0.333])) } });
		db.transaction((tx) => convertMetricValues(tx, me, h.taskId, h.ids[0], 60));
		expect(summaryOf(h.occ().id, h.taskId)).toMatchObject({ [h.ids[0]]: 60, _split: { [h.ids[1]]: Object.fromEntries(three.map((id) => [id, 19.98])) } });
	});
});
