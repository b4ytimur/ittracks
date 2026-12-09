// Swarm round 6, Stats and Insights (MEDIUM and LOW), each as its tester hit it, against a real (in-memory) database.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { settleAll, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { addTemplate } from './repo/templates';
import { loadDataset } from './stats';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import { habitForm, taskForm } from '#lib/forms.ts';
import { galleryItem } from '#lib/gallery/index.ts';
import { addDays } from '#lib/engine/dates.ts';
import { DEFAULT_RANGES } from '#lib/engine/day.ts';
import { topTriggers } from '#lib/engine/triggers.ts';
import { bestStreak } from '#lib/engine/streak.ts';
import { partsOf, prepare } from '#lib/stats/engine.ts';
import { titleForRange } from '#lib/stats/catalog.ts';
import { duration } from '#lib/stats/format.ts';
import { lowerFirst } from '#lib/stats/sentence.ts';
import { measuresOf } from '../../routes/(app)/stats/insights/answer';

let me: string;
let app: Actor;
let today: string;
const d = (n: number) => addDays(today, n);
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Record<string, unknown>;
const tagged = (name: string, tag: string) =>
	saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [{ name: tag, level: 1 }], metrics: [], parts: [], collectionIds: [] }))!;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('round6stats', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

describe('Missed days caught up at once take turns with their prompts (creative)', () => {
	it('picks each prompt in turn, not the same few again', () => {
		const prompts = ['Breakfast still life', 'Hands holding something', 'A creature made of fruit'].map((n) => tagged(n, 'drawing-prompt'));
		const v = randomUUID();
		const start = d(-9);
		const id = saveHabit(
			me,
			null,
			habitForm.parse({
				name: 'Sketch a prompt',
				direction: 'build',
				startDate: start,
				unlogged: 'missed',
				variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId: null, fillRule: { must: { 'drawing-prompt': 1 } }, sets: null, targets: {} }] }],
				schedule: { kind: 'interval', every: 1, start, variantId: v }
			}),
			today
		)!;
		settleAll(me, today);
		const picked = db
			.select({ picks: occurrence.picks })
			.from(occurrence)
			.where(eq(occurrence.habitId, id))
			.orderBy(asc(occurrence.date))
			.all()
			.flatMap((o) => Object.values(o.picks ?? {}));
		expect(picked).toHaveLength(9);
		for (const p of prompts) expect(picked.filter((x) => x === p)).toHaveLength(3);
		// Never the same prompt two days running.
		expect(picked.some((p, i) => i > 0 && picked[i - 1] === p)).toBe(false);
	});
});

describe('Slip times use the parts of the day Settings lists (quitter)', () => {
	const slip = (time: string) => ({ count: 1, time, place: null, feeling: null, withWhom: null });
	it('reads them in the user’s own parts', () => {
		const ranges = [{ name: 'Work', start: '09:00', end: '17:00' }, { name: 'Evening', start: '17:00', end: '23:00' }];
		const top = topTriggers([slip('14:00'), slip('15:30'), slip('19:00')], { ranges });
		expect(top.find((t) => t.kind === 'time')).toEqual({ kind: 'time', label: 'during work', percent: 67 });
	});
	it('reads them in the same suggested parts as Stats while Settings lists none', () => {
		const top = topTriggers([slip('18:00'), slip('19:30'), slip('21:00')]);
		expect(top.find((t) => t.kind === 'time')?.label).toBe('in the evening');
		expect(partsOf(loadDataset(me, 'UTC'))).toEqual(DEFAULT_RANGES);
	});
});

describe('A card named for its range follows a new range (language)', () => {
	it('changes or drops the range words in its name', () => {
		expect(titleForRange('Minutes this week', 'week', 'month')).toBe('Minutes this month');
		expect(titleForRange('Minutes this week', 'week', 'page')).toBe('Minutes');
		expect(titleForRange('Ruby this week, Practice', 'week', 'since:2026-11-30')).toBe('Ruby, Practice');
		expect(titleForRange('Bench press', 'week', 'month')).toBe('Bench press');
	});
	it('writes the board’s range in a sentence without lowering a month name', () => {
		expect(lowerFirst('Since Nov 30, 2026')).toBe('since Nov 30, 2026');
	});
});

describe('Insights marks the fields of an archived habit (language)', () => {
	it('puts a field only an archived habit logs under Archived', () => {
		const id = addTemplate(me, galleryItem('language-daily')!.template, { today, answers: { mins: 20 } });
		if ('error' in id) throw new Error(id.error);
		db.update(habit).set({ startDate: d(-10), settledThrough: null }).where(eq(habit.id, id.habitId)).run();
		run('log_value', { habit: id.habitId, field: 'Minutes', date: d(-2), value: 15, finish: 'yes' });
		const field = () => measuresOf(prepare(loadDataset(me, 'UTC'))).find((m) => m.key.startsWith('f:') && m.label.startsWith('Minutes'));
		expect(field()?.group).toBe('fields');
		db.update(habit).set({ archived: true }).where(eq(habit.id, id.habitId)).run();
		expect(field()?.group).toBe('archived');
		expect(field()?.label).toMatch(/\(archived\)$/);
		db.update(habit).set({ archived: false }).where(eq(habit.id, id.habitId)).run();
	});
});

describe('Streaks and summaries (runner, poweruser)', () => {
	it('never says the longest streak is below the streak now', () => {
		const marks = [-3, -2, -1].map((n) => ({ date: d(n), status: 'done' as const, level: null }));
		expect(bestStreak(marks, { kind: 'strict' })).toBe(3);
		expect(bestStreak(marks, { kind: 'consistency', days: 30 })).toBeNull();
	});
	it('habit_summary takes one habit by name', () => {
		const r = addTemplate(me, galleryItem('reading')!.template, { today, answers: { pages: 10 } });
		if ('error' in r) throw new Error(r.error);
		db.update(habit).set({ startDate: d(-10), settledThrough: null }).where(eq(habit.id, r.habitId)).run();
		for (const n of [-4, -3, -2, -1]) run('log_value', { habit: r.habitId, date: d(n), value: 10, finish: 'yes' });
		const s = run('habit_summary', { habit: 'Read', days: 30 }) as { habits: { habit: string; streakNow: { value: number }; longestRunEver: number }[] };
		expect(s.habits).toHaveLength(1);
		expect(s.habits[0].longestRunEver).toBeGreaterThanOrEqual(s.habits[0].streakNow.value);
	});
});

describe('Short times (runner)', () => {
	it('says under 1 s instead of 0 min', () => {
		expect(duration(0.004)).toBe('under 1 s');
		expect(duration(0)).toBe('0 min');
		expect(duration(1.5)).toBe('1 min 30 s');
	});
});
