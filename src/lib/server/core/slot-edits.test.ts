// One Slot at a time: the slot change adds, changes or takes out a Slot without sending the
// habit's whole Variants list, merges targets by field, and answers like edit_habit (logsFollow,
// warnings, undo).
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { habit, metric, task } from '../db/schema';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { getHabitForm } from '../repo/habits';
import { appActor, ActionError, type Actor } from './actor';
import { runAction } from './actions';

let me: string;
let app: Actor;

type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Row;
const setup = (changes: unknown[], apply = false) => run('setup', { changes, ...(apply ? { apply: true } : {}) });
const refused = (fn: () => unknown, text: RegExp) => {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(ActionError);
		expect((e as ActionError).message).toMatch(text);
		return;
	}
	throw new Error('expected a refusal');
};
const form = (name: string) => {
	const id = db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, name))).get()!.id;
	return getHabitForm(me, id)!;
};
const taskId = (name: string) => db.select({ id: task.id }).from(task).where(and(eq(task.accountId, me), eq(task.name, name))).get()!.id;
const field = (taskName: string, name: string) => db.select({ id: metric.id }).from(metric).where(and(eq(metric.taskId, taskId(taskName)), eq(metric.name, name))).get()!.id;
const slotsOf = (name: string, v = 0) => form(name).variants[v].slots.map((s) => db.select({ name: task.name }).from(task).where(eq(task.id, s.taskId!)).get()?.name);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('slot-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	const lifts = (name: string) => ({ name, metrics: [{ name: 'Weight', type: 'number', unit: 'kg', repeats: true }, { name: 'Reps', type: 'count', repeats: true }] });
	setup(
		[
			{ op: 'add_task', task: lifts('Squat') },
			{ op: 'add_task', task: lifts('Lunge') },
			{ op: 'add_task', task: { name: 'Plank', metrics: [{ name: 'Time', type: 'duration', unit: 'sec' }] } },
			{
				op: 'add_habit',
				habit: {
					name: 'Legs',
					schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] },
					levels: { enabled: true },
					variants: [
						{
							name: 'Legs',
							slots: [
								{ taskId: 'Squat', sets: 3, targets: { Weight: 60, Reps: 5 } },
								{ taskId: 'Lunge', sets: 2, targets: { Reps: 10 } }
							]
						}
					]
				}
			},
			{
				op: 'add_habit',
				habit: {
					name: 'Gym',
					schedule: { kind: 'rotation', step: 'variant', order: ['A', 'B'] },
					variants: [
						{ id: 'A', name: 'A', slots: [{ taskId: 'Squat', sets: 5, targets: { Reps: 5 } }] },
						{ id: 'B', name: 'B', slots: [{ taskId: 'Lunge', sets: 3 }, { taskId: 'Lunge', sets: 2 }] }
					]
				}
			}
		],
		true
	);
});

describe('changing a Slot', () => {
	it('merges targets by field name and leaves the rest of the habit as it was', () => {
		const before = form('Legs');
		const a = setup([{ op: 'slot', habit: 'Legs', slot: 'Squat', set: { targets: { Reps: 8 }, minSets: 1 } }], true);
		expect(a.summary).toEqual(['Change habit “Legs”: change Slot 1 “Squat”: targets, minSets']);
		const after = form('Legs');
		const squat = after.variants[0].slots[0];
		expect(squat.targets).toEqual({ [field('Squat', 'Weight')]: 60, [field('Squat', 'Reps')]: 8 });
		expect(squat.minSets).toBe(1);
		expect(squat.id).toBe(before.variants[0].slots[0].id);
		expect(after.variants[0].slots[1]).toEqual(before.variants[0].slots[1]);
		run('setup_undo', { undo: a.undo });
		expect(form('Legs')).toEqual(before);
	});

	it('takes a field\'s number away with null, and picks a Slot by its place or id', () => {
		const a = setup([{ op: 'slot', habit: 'Legs', slot: 1, set: { targets: { Weight: null } } }], true);
		expect(form('Legs').variants[0].slots[0].targets).toEqual({ [field('Squat', 'Reps')]: 5 });
		run('setup_undo', { undo: a.undo });
		const id = form('Legs').variants[0].slots[1].id;
		const p = setup([{ op: 'slot', habit: 'Legs', slot: id, set: { sets: 4 } }]);
		expect(p.summary).toEqual(['Change habit “Legs”: change Slot 2 “Lunge”: sets']);
	});

	it('another Task drops the old numbers, which belong to the old Task\'s fields', () => {
		const p = setup([{ op: 'slot', habit: 'Legs', slot: 'Lunge', set: { taskId: 'Plank', targets: { Time: 60 } } }]);
		const after = ((p.after as Row).habits as Row[])[0];
		const slot = ((after.variants as Row[])[0].tasks as Row[])[1];
		expect(slot).toMatchObject({ task: 'Plank', targets: { Time: 60 } });
	});

	it('says nothing changes when the numbers are the same', () => {
		const p = setup([{ op: 'slot', habit: 'Legs', slot: 'Squat', set: { sets: 3 } }]);
		expect(p.summary).toEqual(['Habit “Legs”: nothing changes']);
	});
});

describe('adding and taking out a Slot', () => {
	it('adds a Slot at a place, from names', () => {
		const a = setup([{ op: 'slot', habit: 'Legs', set: { taskId: 'Plank', targets: { Time: 45 } }, at: 2 }], true);
		expect(a.summary).toEqual(['Change habit “Legs”: add Slot 2 “Plank”']);
		expect(slotsOf('Legs')).toEqual(['Squat', 'Plank', 'Lunge']);
		expect(form('Legs').variants[0].slots[1].targets).toEqual({ [field('Plank', 'Time')]: 45 });
		run('setup_undo', { undo: a.undo });
		expect(slotsOf('Legs')).toEqual(['Squat', 'Lunge']);
	});

	it('adds at the end by default, and removes one by its Task', () => {
		const a = setup([{ op: 'slot', habit: 'Legs', set: { taskId: 'Plank' } }], true);
		expect(slotsOf('Legs')).toEqual(['Squat', 'Lunge', 'Plank']);
		const r = setup([{ op: 'slot', habit: 'Legs', slot: 'Plank', delete: true }], true);
		expect(r.summary).toEqual(['Change habit “Legs”: remove Slot 3 “Plank”']);
		expect(slotsOf('Legs')).toEqual(['Squat', 'Lunge']);
		run('setup_undo', { undo: r.undo });
		run('setup_undo', { undo: a.undo });
	});
});

describe('picking the Variant and the Slot', () => {
	it('says what is missing when the change is unclear', () => {
		refused(() => setup([{ op: 'slot', habit: 'Legs' }]), /Say which Slot with slot.*or send set alone to add one/);
		refused(() => setup([{ op: 'slot', habit: 'Legs', slot: 1 }]), /Send set .*or delete: true/);
		refused(() => setup([{ op: 'slot', habit: 'Legs', slot: 1, set: { sets: 2 }, at: 2 }]), /at places a new Slot/);
	});

	it('asks which Variant when the habit has more than one, and names it in the summary', () => {
		refused(() => setup([{ op: 'slot', habit: 'Gym', slot: 1, set: { sets: 4 } }]), /“Gym” has 2 Variants: say which with variant \(A, B\)/);
		const p = setup([{ op: 'slot', habit: 'Gym', variant: 'a', slot: 'Squat', set: { sets: 4 } }]);
		expect(p.summary).toEqual(['Change habit “Gym”: change Slot 1 “Squat”: sets in “A”']);
		refused(() => setup([{ op: 'slot', habit: 'Gym', variant: 'C', slot: 1, delete: true }]), /no Variant “C”\. Its Variants: A, B/);
	});

	it('asks for the place when two Slots use the Task, and lists the Slots when nothing matches', () => {
		refused(() => setup([{ op: 'slot', habit: 'Gym', variant: 'B', slot: 'Lunge', delete: true }]), /2 Slots with “Lunge” \(1, 2\): say which by its place/);
		refused(() => setup([{ op: 'slot', habit: 'Gym', variant: 'B', slot: 'Deadlift', delete: true }]), /no Slot “Deadlift”\. Its Slots: 1 Lunge, 2 Lunge/);
		refused(() => setup([{ op: 'slot', habit: 'Gym', variant: 'B', slot: 3, delete: true }]), /has 2 Slots: 1 Lunge, 2 Lunge/);
	});
});

describe('numbers the habit can\'t take', () => {
	it('are named in a warning instead of going quietly', () => {
		const p = setup([{ op: 'slot', habit: 'Gym', variant: 'A', slot: 1, set: { minSets: 2 } }]);
		expect(p.summary).toEqual(['Habit “Gym”: nothing changes']);
		expect((p.changes as Row[])[0].warnings).toEqual([
			'Not saved: Slot 1 of “A”: minSets. Why: Levels are off on “Gym” (turn them on first in the same request: edit_habit set: { levels: { enabled: true } }).'
		]);
		const both = setup([
			{ op: 'edit_habit', habit: 'Gym', set: { levels: { enabled: true } } },
			{ op: 'slot', habit: 'Gym', variant: 'A', slot: 1, set: { minSets: 2 } }
		]);
		expect((both.changes as Row[])[1]).toMatchObject({ summary: 'Change habit “Gym”: change Slot 1 “Squat”: minSets in “A”', warnings: [] });
	});
});

describe('logs already finished', () => {
	it('warn as edit_habit does, and take the new Slot with logsFollow', () => {
		run('log_done', { habit: 'Legs' });
		const p = setup([{ op: 'slot', habit: 'Legs', set: { taskId: 'Plank' } }]);
		expect(((p.changes as Row[])[0].warnings as string[]).join(' ')).toMatch(/today's log \(done\) keeps the Slots it had.*logsFollow: "today"/);
		const a = setup([{ op: 'slot', habit: 'Legs', set: { taskId: 'Plank' }, logsFollow: 'today' }], true);
		expect(a.summary).toEqual(["Change habit “Legs”: add Slot 3 “Plank”; today's log (done) takes the Slots as they are now"]);
		run('setup_undo', { undo: a.undo });
	});
});

describe('reading one setting across habits', () => {
	it('setup_read ref habits gives each habit the form paths asked for', () => {
		const r = run('setup_read', { ref: 'habits', fields: ['unlogged', 'levels.enabled', 'cue.time'] });
		const legs = (r.habits as Row[]).find((h) => h.name === 'Legs')!;
		expect(legs).toEqual({ id: expect.any(String), name: 'Legs', unlogged: 'missed', 'levels.enabled': true, 'cue.time': null });
		expect((r.habits as Row[]).find((h) => h.name === 'Gym')).toMatchObject({ 'levels.enabled': false });
	});

	it('without fields, each habit\'s settings in short; an unknown path lists the form\'s fields', () => {
		const r = run('setup_read', { ref: 'habits' });
		expect((r.habits as Row[]).map((h) => h.name).sort()).toEqual(['Gym', 'Legs']);
		expect((r.habits as Row[]).find((h) => h.name === 'Legs')).toMatchObject({ streakRule: 'neverTwice', levels: expect.any(Object) });
		refused(() => run('setup_read', { ref: 'habits', fields: ['bedtime'] }), /no “bedtime”\. Its fields: name, direction/);
	});
});
