// A level as a plan (engine/levels.ts) against a real (in-memory) database: one tap at the Minimum logs only the Tasks
// given a Minimum, each with the Minimum's own sets, the Stretch its own sets, and the habit editor keeps both.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { settleAll, userToday } from './today';
import { checkHabitForm, getHabitForm, saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import { progressForIds } from './progress';
import { isPartial } from '#lib/engine/progress.ts';
import { TEMPLATE_VERSION } from '#lib/template.ts';

let me: string;
let app: Actor;
let today: string;
const d = (n: number) => addDays(today, n);
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Record<string, unknown>;
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get()!;
const save = (f: unknown) => saveHabit(me, null, habitForm.parse(f), today)!;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('levelplan', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

/** A Task logged per set with one Reps field. */
function exercise(name: string) {
	const reps = randomUUID();
	const id = saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: reps, name: 'Reps', type: 'count', repeats: true }], parts: [] }))!;
	return { id, reps };
}
const repsOf = (occId: string, t: { id: string; reps: string }) =>
	db.select().from(entry).where(eq(entry.occurrenceId, occId)).all().filter((e) => e.taskId === t.id).map((e) => (e.values as Record<string, unknown>)[t.reps]);

/** A daily routine: Cat-cow 1×10, Bridge 2×10, Bird dog 2×8, Plank 2×10, with a Minimum of Cat-cow, 1 Bridge and 1 Bird dog of 6. */
function backRoutine(name: string) {
	const [cat, bridge, dog, plank] = ['Cat-cow', 'Bridge', 'Bird dog', 'Plank'].map((n) => exercise(`${name} ${n}`));
	const v = randomUUID();
	const slot = (t: { id: string; reps: string }, sets: number, reps: number, more: Record<string, unknown> = {}) => ({ id: randomUUID(), taskId: t.id, fillRule: null, sets, targets: { [t.reps]: reps }, ...more });
	const id = save({
		name,
		direction: 'build',
		startDate: d(-3),
		levels: { enabled: true, minimum: 'Four minutes', target: 'All of it', stretch: '' },
		variants: [
			{
				id: v,
				name: 'Main',
				slots: [
					slot(cat, 1, 10, { minSets: 1 }),
					slot(bridge, 2, 10, { minSets: 1, stretchSets: 3 }),
					slot(dog, 2, 8, { minSets: 1, minTargets: { [dog.reps]: 6 } }),
					slot(plank, 2, 10)
				]
			}
		],
		schedule: { kind: 'interval', every: 1, start: d(-3), variantId: v }
	});
	return { id, cat, bridge, dog, plank };
}

describe('a level is a plan of its own', () => {
	it("one tap at the Minimum logs only the Tasks given a Minimum, each with the Minimum's sets", () => {
		const r = backRoutine('Back min');
		settleAll(me, today);
		run('log_done', { habit: r.id, date: d(-1), how: 'targets', level: 'minimum' });
		const occ = rowOn(r.id, d(-1));
		expect(occ.level).toBe('minimum');
		expect(repsOf(occ.id, r.cat)).toEqual([10]);
		expect(repsOf(occ.id, r.bridge)).toEqual([10]);
		expect(repsOf(occ.id, r.dog)).toEqual([6]);
		expect(repsOf(occ.id, r.plank)).toEqual([]);
	});

	it("the Stretch logs every Task, with a Task's Stretch sets where it has them", () => {
		const r = backRoutine('Back stretch');
		settleAll(me, today);
		run('log_done', { habit: r.id, date: d(-1), how: 'targets', level: 'stretch' });
		const occ = rowOn(r.id, d(-1));
		expect(repsOf(occ.id, r.bridge)).toEqual([10, 10, 10]);
		expect(repsOf(occ.id, r.plank)).toEqual([10, 10]);
		expect(repsOf(occ.id, r.dog)).toEqual([8, 8]);
	});

	it('Target logs the whole plan as before', () => {
		const r = backRoutine('Back target');
		settleAll(me, today);
		run('log_done', { habit: r.id, date: d(-1), how: 'targets', level: 'target' });
		const occ = rowOn(r.id, d(-1));
		expect([r.cat, r.bridge, r.dog, r.plank].map((t) => repsOf(occ.id, t).length)).toEqual([1, 2, 2, 2]);
	});

	it("the habit editor's form keeps each level's sets, and Levels off clears them", () => {
		const r = backRoutine('Back form');
		const form = getHabitForm(me, r.id)!;
		expect(form.variants[0].slots.map((s) => [s.minSets, s.stretchSets])).toEqual([[1, null], [1, 3], [1, null], [null, null]]);
		const off = checkHabitForm({ ...form, levels: { ...form.levels, enabled: false } }).form;
		expect(off.variants[0].slots.every((s) => s.minSets == null && s.stretchSets == null)).toBe(true);
	});
});

describe('a Task says which days it is part of', () => {
	/** Cat-cow on every day (no Minimum numbers), Bridge and Plank from the Target, a Stretch-only Bird dog. */
	function marked(name: string) {
		const r = backRoutine(name);
		const form = getHabitForm(me, r.id)!;
		const mark = ['minimum', 'target', 'stretch', 'target'] as const;
		const slots = form.variants[0].slots.map((s, i) => ({ ...s, minSets: null, minTargets: {}, fromLevel: mark[i] }));
		saveHabit(me, r.id, habitForm.parse({ ...form, variants: [{ ...form.variants[0], slots }] }), today);
		return r;
	}

	it('the Minimum holds the Tasks marked for every day, at their Target numbers', () => {
		const r = marked('Back marked min');
		settleAll(me, today);
		run('log_done', { habit: r.id, date: d(-1), how: 'targets', level: 'minimum' });
		const occ = rowOn(r.id, d(-1));
		expect([r.cat, r.bridge, r.dog, r.plank].map((t) => repsOf(occ.id, t))).toEqual([[10], [], [], []]);
	});

	it('Target leaves the Stretch-only Task out, and the day is done without it', () => {
		const r = marked('Back marked target');
		settleAll(me, today);
		run('log_done', { habit: r.id, date: d(-1), how: 'targets', level: 'target' });
		const occ = rowOn(r.id, d(-1));
		expect([r.cat, r.bridge, r.dog, r.plank].map((t) => repsOf(occ.id, t).length)).toEqual([1, 2, 0, 2]);
		expect(occ.status).toBe('done');
		// Every step of the Target's plan is there: nothing is short for want of the Stretch-only Task.
		expect(isPartial(progressForIds([occ.id]).get(occ.id))).toBe(false);
	});

	it('a Stretch day adds the Stretch-only Task', () => {
		const r = marked('Back marked stretch');
		settleAll(me, today);
		run('log_done', { habit: r.id, date: d(-1), how: 'targets', level: 'stretch' });
		expect(repsOf(rowOn(r.id, d(-1)).id, r.dog)).toEqual([8, 8]);
	});

	it('the form keeps the marks; a Task off the Minimum has no Minimum numbers, and Levels off clears the marks', () => {
		const r = marked('Back marked form');
		const form = getHabitForm(me, r.id)!;
		expect(form.variants[0].slots.map((s) => s.fromLevel)).toEqual(['minimum', 'target', 'stretch', 'target']);
		const withMin = { ...form, variants: [{ ...form.variants[0], slots: form.variants[0].slots.map((s) => ({ ...s, minSets: 1 })) }] };
		expect(checkHabitForm(withMin).form.variants[0].slots.map((s) => s.minSets ?? null)).toEqual([1, null, null, null]);
		const off = checkHabitForm({ ...form, levels: { ...form.levels, enabled: false } }).form;
		expect(off.variants[0].slots.every((s) => s.fromLevel == null)).toBe(true);
	});

	it('setup sets it on one Slot, and describe and templates carry it', () => {
		const r = marked('Back marked setup');
		run('setup', { changes: [{ op: 'slot', habit: r.id, slot: 4, set: { fromLevel: 'stretch' } }], apply: true });
		const h = (run('describe') as { habits: { id: string; variants: { tasks: { fromLevel?: string }[] }[] }[] }).habits.find((x) => x.id === r.id)!;
		expect(h.variants[0].tasks.map((t) => t.fromLevel)).toEqual(['minimum', 'target', 'stretch', 'stretch']);
		const file = (run('setup_read', { ref: `habit:${r.id}`, as: 'template' }) as { template: { version: number; habit: { variants: { slots: { fromLevel?: string }[] }[] } } }).template;
		expect(file.version).toBe(TEMPLATE_VERSION);
		expect(file.habit.variants[0].slots.map((s) => s.fromLevel)).toEqual(['minimum', 'target', 'stretch', 'stretch']);
	});
});
