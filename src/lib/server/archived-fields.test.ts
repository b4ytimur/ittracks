// A field taken off a Task with logs kept is archived; its page lists it and puts it back as it was, checked against
// what it was, so its logged values keep their kind.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from './db';
import { entry, occurrence } from './db/schema';
import { createAccount } from './auth';
import { archivedFields, blankTask, getTaskForm, saveTask } from './repo/tasks';
import { saveHabit } from './repo/habits';
import { patchTask, taskPatch } from './task-patch';
import { appActor } from './core/actor';
import { habitForm, taskForm } from '#lib/forms.ts';
import { checkTask } from '#lib/rules/task.ts';

let me: string;
let other: string;
const today = '2026-11-22';

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('archived-fields', 'correct horse battery');
	other = await createAccount('archived-fields-other', 'correct horse battery');
});

/** A Task with Weight (logged once) and Notes (never logged). */
function logged() {
	const w = crypto.randomUUID();
	const n = crypto.randomUUID();
	const id = saveTask(me, null, taskForm.parse({ name: `Squat ${w}`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: w, name: 'Weight', type: 'number', unit: 'kg', repeats: false }, { id: n, name: 'Notes', type: 'text', repeats: false }], parts: [] }))!;
	const v = crypto.randomUUID();
	const s = crypto.randomUUID();
	const h = saveHabit(me, null, habitForm.parse({ name: 'Legs', direction: 'build', startDate: '2026-11-01', variants: [{ id: v, name: 'A', slots: [{ id: s, taskId: id, fillRule: null, sets: null }] }], schedule: { kind: 'interval', every: 1, start: '2026-11-01', variantId: v } }), today)!;
	const o = crypto.randomUUID();
	db.insert(occurrence).values({ id: o, habitId: h, variantId: v, date: '2026-11-20', status: 'done' }).run();
	db.insert(entry).values({ id: crypto.randomUUID(), occurrenceId: o, taskId: id, path: s, values: { [w]: 100 }, sortOrder: 0 }).run();
	return { id, w, n };
}
const patch = (id: string, set: Record<string, unknown>, was: Record<string, unknown>) => patchTask(appActor(me, undefined), id, taskPatch.parse({ set, was }));

describe('a field taken off with its logs kept', () => {
	it('is listed to put back; one never logged is gone for good', () => {
		const { id, w } = logged();
		expect(patch(id, { metrics: [] }, { metrics: getTaskForm(me, id)!.metrics })).toHaveProperty('form');
		expect(archivedFields(me, id).map((m) => [m.id, m.name, m.unit])).toEqual([[w, 'Weight', 'kg']]);
		expect(archivedFields(other, id)).toEqual([]);
	});

	it('comes back as it was, with its id, so its logs line up again', () => {
		const { id, w } = logged();
		patch(id, { metrics: [] }, { metrics: getTaskForm(me, id)!.metrics });
		const [weight] = archivedFields(me, id);
		expect(patch(id, { metrics: [weight] }, { metrics: [] })).toHaveProperty('form');
		expect(getTaskForm(me, id)!.metrics.map((m) => m.id)).toEqual([w]);
		expect(archivedFields(me, id)).toEqual([]);
	});

	it('keeps its kind on the way back, as a field with logs does', () => {
		const { id } = logged();
		patch(id, { metrics: [] }, { metrics: getTaskForm(me, id)!.metrics });
		const [weight] = archivedFields(me, id);
		const r = patch(id, { metrics: [{ ...weight, type: 'text', unit: '' }] }, { metrics: [] });
		expect(r).toMatchObject({ error: expect.stringMatching(/^Weight: /) });
		expect(archivedFields(me, id)).toHaveLength(1);
	});
});

it('starts a Task from a name alone with a new Task’s words', () => {
	expect(blankTask('Stretch')).toMatchObject({ name: 'Stretch', metrics: [], rowOne: 'entry', rowMany: 'entries', betweenName: 'Pause' });
});

describe('less is better', () => {
	const field = (over: object) => taskForm.parse({ ...blankTask('Effort'), metrics: [{ id: crypto.randomUUID(), name: 'Effort', type: 'choice', repeats: false, better: 'less', ...over }] }).metrics[0];
	const a = '5a8d3f1e-0000-4000-8000-000000000001';
	const b = '5a8d3f1e-0000-4000-8000-000000000002';
	const choices = [{ id: a, name: 'Easy' }, { id: b, name: 'Hard' }];

	it('stays on a Choice with a number per option, which Stats charts', () => {
		const f = checkTask({ ...blankTask('Effort'), metrics: [field({ choices, scores: { [a]: 1, [b]: 3 } })] }).form;
		expect(f.metrics[0].better).toBe('less');
	});

	it('goes from a Choice with no numbers', () => {
		const f = checkTask({ ...blankTask('Effort'), metrics: [field({ choices })] }).form;
		expect(f.metrics[0].better).toBeNull();
	});
});
