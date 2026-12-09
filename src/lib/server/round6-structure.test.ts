// Swarm round 6, habits and their structure (MEDIUM and LOW), each as its tester hit it, against a real (in-memory) database.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { habit, metric, task } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, settleAll, userToday } from './today';
import { getHabitForm, saveHabit } from './repo/habits';
import { dropUnusedTasks, saveTask, taskUsage } from './repo/tasks';
import { addArea } from './repo/areas';
import { moveHabit } from './habit-actions';
import { patchHabit } from './habit-patch';
import { hasJournal } from './journal';
import { loadDataset } from './stats';
import { trash } from './trash';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { describeSchedule } from '#lib/describe.ts';
import { moveChoices } from '#lib/ui/list.ts';
import { nextDays } from '#lib/ui/schedule.ts';
import { unitFor } from '#lib/stats/format.ts';
import { checkTask } from '#lib/rules/task.ts';
import { barSays } from '#lib/bulk/catalog.ts';

let me: string;
let today: string;
const d = (n: number) => addDays(today, n);
const save = (f: unknown) => saveHabit(me, null, habitForm.parse(f), today)!;
const group = (name: string, ago: number, areaId: string | null = null) =>
	save({ name, direction: 'build', startDate: d(-ago), variants: [], schedule: { kind: 'group', target: null, minimum: null }, areaId });
function daily(name: string, ago: number, more: Record<string, unknown> = {}) {
	const v = randomUUID();
	const start = d(-ago);
	return save({ name, direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v }, ...more });
}
const plainTask = (name: string, more: Record<string, unknown> = {}): string =>
	saveTask(
		me,
		null,
		taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: randomUUID(), name: 'Minutes', type: 'duration', unit: 'min', repeats: false }], parts: [], collectionIds: [], ...more })
	)!;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('round6structure', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
});

describe('A past day shows a moved chore where it was (family)', () => {
	it('keeps its group and Area of that day, as Stats does', () => {
		const aarav = addArea(me, 'Aarav')!.id;
		const maya = addArea(me, 'Maya')!.id;
		const a = group('Aarav’s chores', 5, aarav);
		const m = group('Maya’s chores', 5, maya);
		const chore = daily('Take out trash', 5, { areaId: aarav, parentId: a });
		settleAll(me, today);
		moveHabit(me, chore, m, today);
		const f = getHabitForm(me, chore)!;
		patchHabit(me, chore, { set: { areaId: maya }, was: { areaId: f.areaId }, applies: 'today', keep: false }, today);

		const then = loadToday(me, d(-2), today);
		const item = [...then.build, ...then.resting].find((i) => i.habitId === chore)!;
		expect([item.parentId, item.areaId]).toEqual([a, aarav]);
		const now = loadToday(me, today);
		const it2 = [...now.build, ...now.resting].find((i) => i.habitId === chore)!;
		expect([it2.parentId, it2.areaId]).toEqual([m, maya]);
	});
});

describe('Tasks made in an editor that was left go again (student)', () => {
	it('drops a Task nothing uses, and keeps one a habit uses', () => {
		const lone = plainTask('Focus time');
		const used = plainTask('Deep work');
		const v = randomUUID();
		save({ name: 'Study', direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId: used, fillRule: null, sets: null, targets: {} }] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } });
		expect(dropUnusedTasks(me, [lone, used])).toEqual([lone]);
		expect(db.select().from(task).where(eq(task.id, lone)).get()).toBeUndefined();
		expect(db.select().from(task).where(eq(task.id, used)).get()).toBeTruthy();
	});
});

describe('Library and Stats leave deleted habits out, and mark archived ones (beginner, student)', () => {
	it('lists only live and archived users of a Task, the archived marked', () => {
		const t = plainTask('Stretch');
		const mk = (name: string) => {
			const v = randomUUID();
			return save({ name, direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId: t, fillRule: null, sets: null, targets: {} }] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } });
		};
		const live = mk('Stretch daily');
		const old = mk('Stretch old');
		const gone = mk('Stretch gone');
		db.update(habit).set({ archived: true }).where(eq(habit.id, old)).run();
		trash(me, 'habit', gone, today);
		expect(taskUsage(me).get(t)!.habits.map((h) => h.name).sort()).toEqual(['Stretch daily', 'Stretch old (archived)']);
		const ds = loadDataset(me, 'UTC');
		expect(ds.habits.some((h) => h.id === gone)).toBe(false);
		expect(ds.habits.some((h) => h.id === live)).toBe(true);
	});
});

describe('A rotation’s new order says what it does to today (family)', () => {
	it('names the Variant whose turn today is now', () => {
		const [a, b] = [randomUUID(), randomUUID()];
		const start = d(-1);
		const id = save({
			name: 'Feed Biscuit',
			direction: 'build',
			startDate: start,
			variants: [{ id: a, name: 'Aarav', slots: [] }, { id: b, name: 'Maya', slots: [] }],
			schedule: { kind: 'rotation', step: 'variant', onMiss: 'skip', weekdays: [], start, order: [{ variantId: a, restDays: 0 }, { variantId: b, restDays: 0 }] }
		});
		settleAll(me, today);
		const was = getHabitForm(me, id)!;
		const schedule = { ...was.schedule!, order: [{ variantId: b, restDays: 0 }, { variantId: a, restDays: 0 }] };
		const r = patchHabit(me, id, { set: { schedule }, was: { schedule: was.schedule }, applies: 'today', keep: true }, today) as { said?: string };
		expect(r.said).toMatch(/^Today is now (Aarav|Maya)\.$/);
	});
});

describe('Start a daily journal (creative)', () => {
	it('a long field without prompts is notes, not a journal', () => {
		const notesOnly = plainTask('Drawing', { metrics: [{ id: randomUUID(), name: 'What I learned', type: 'text', unit: '', repeats: false, long: true }] });
		expect(hasJournal(me)).toBe(false);
		db.update(metric).set({ prompts: ['What went well today?'] }).where(eq(metric.taskId, notesOnly)).run();
		expect(hasJournal(me)).toBe(true);
	});
});

describe('Words (shiftworker, quitter, language)', () => {
	it('says 1 time a week, and rest days only when there are some', () => {
		expect(describeSchedule({ kind: 'frequency', times: 1, period: 'week', variantId: 'a' })).toBe('1 time a week');
		const order = [
			{ variantId: 'a', restDays: 0 },
			{ variantId: 'b', restDays: 0 }
		];
		expect(describeSchedule({ kind: 'rotation', step: 'variant', onMiss: 'wait', weekdays: [], start: today, order })).toBe('Rotation of 2 Variants');
		expect(describeSchedule({ kind: 'rotation', step: 'variant', onMiss: 'wait', weekdays: [], start: today, order: [{ variantId: 'a', restDays: 1 }, ...order] })).toBe('Rotation of 2 Variants in 3 turns with rest days');
	});
	it('a unit after one drops its plural ending', () => {
		expect([unitFor(1, 'words'), unitFor(1, 'glasses'), unitFor(1, 'lbs'), unitFor(2, 'words'), unitFor(1, 'min'), unitFor(1, 'kg')]).toEqual(['word', 'glass', 'lb', 'words', 'min', 'kg']);
	});
	it('the bulk bar says what will change', () => {
		expect(barSays({ error: '', applying: false, filled: true, preview: { count: 3, notes: [] }, left: 0 })).toBe('3 will change.');
	});
});

describe('The Move menu says why a move isn’t offered (quitter)', () => {
	it('lists a refused Put inside, disabled, with its reason', () => {
		const keys = ['wind-down', 'quit'];
		const c = moveChoices(keys, 'quit', { allowed: (m) => m.position !== 'inside', nameOf: (k) => k, whyNot: (m) => (m.position === 'inside' ? 'A habit to break can’t sit inside another habit yet.' : null) });
		expect(c.map((x) => [x.label, x.why ?? null])).toEqual([
			['Move up', null],
			['Put inside wind-down', 'A habit to break can’t sit inside another habit yet.']
		]);
	});
});

describe('Next due for a rotation that waits (gym)', () => {
	it('goes on from what was done, not from the start', () => {
		const [a, b, c] = ['A', 'B', 'C'];
		const s = { kind: 'rotation' as const, step: 'variant' as const, onMiss: 'wait' as const, weekdays: [], start: d(-4), order: [a, b, c].map((variantId) => ({ variantId, restDays: 0 })) };
		const fresh = nextDays(s, today, 1);
		const after = nextDays(s, today, 1, 62, [
			{ date: d(-2), variantId: 'A', status: 'done' },
			{ date: d(-1), variantId: 'B', status: 'done' }
		]);
		expect(fresh?.[0].variantId).not.toBe('C');
		expect(after?.[0]).toEqual({ date: today, variantId: 'C' });
	});
});

describe('A Task takes two fields with the same name (runner)', () => {
	it('is refused', () => {
		const f = taskForm.parse({ name: 'Run', restTimerEnabled: false, restTimerSeconds: 90, tags: [], parts: [], collectionIds: [], metrics: ['Time', 'time'].map((name) => ({ id: randomUUID(), name, type: 'duration', unit: 'min', repeats: false })) });
		expect(checkTask(f).errors.map((e) => e.reason)).toContain('Two fields have the same name. Give each its own');
	});
});
