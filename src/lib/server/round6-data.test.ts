// Swarm round 6, links, backups, restore and sharing (MEDIUM and LOW), each as its tester hit it, against a real
// (in-memory) database.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { db } from './db';
import { event, habit } from './db/schema';
import { createAccount } from './auth';
import { getUnits, saveSettings } from './settings';
import { userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { startHabit } from './start';
import { keepShared, shareContext, sharedFile, shareStartFor } from './share';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import { quickLog, quickParams } from './core/quick';
import { exportJson, importReplace } from './core/export';
import { habitForm, taskForm } from '#lib/forms.ts';
import { readHabit } from '#lib/say/read.ts';

let me: string;
let app: Actor;
let today: string;
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Record<string, unknown>;
const params = (o: Record<string, string>) => quickParams((k) => o[k] ?? null);

/** A habit with one Task whose number field has no target: `required` or not. */
function withField(name: string, required: boolean, target: number | null = null) {
	const metricId = randomUUID();
	const taskId = saveTask(
		me,
		null,
		taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], parts: [], collectionIds: [], metrics: [{ id: metricId, name: 'Minutes', type: 'duration', unit: 'min', repeats: false, required }] })
	)!;
	const v = randomUUID();
	const id = saveHabit(
		me,
		null,
		habitForm.parse({
			name,
			direction: 'build',
			startDate: today,
			variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId, fillRule: null, sets: null, targets: target === null ? {} : { [metricId]: target } }] }],
			schedule: { kind: 'interval', every: 1, start: today, variantId: v }
		}),
		today
	)!;
	return { id, metricId };
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('round6data', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});

describe('A link or log_done with no value (poweruser)', () => {
	it('marks a habit done when none of its fields is required and there is nothing to copy', () => {
		withField('Stretch', false);
		const r = run('log_done', { habit: 'Stretch' });
		expect(r.status).toBe('done');
		expect(r.missing).toBeUndefined();
	});
	it('still asks for a required field', () => {
		withField('Plank', true);
		const r = run('log_done', { habit: 'Plank' });
		expect(r.status).not.toBe('done');
		expect(r.missing).toEqual(['Plank: Minutes']);
	});
});

describe('A tracker’s link reply (poweruser)', () => {
	it('says the number with its unit, and never “done”', () => {
		const r = startHabit(me, readHabit('track my retention %', getUnits(me)), today);
		if ('error' in r) throw new Error(r.error);
		const out = quickLog(app, 'Retention', params({ value: '82' }));
		expect(out.message).toContain('82 %');
		expect(out.message).not.toMatch(/done/);
	});
});

describe('Restoring a backup (poweruser, coach)', () => {
	it('keeps the event numbers, so a reader that went as far as one isn’t sent everything again', () => {
		withField('Read', false);
		run('log_done', { habit: 'Read' });
		const before = db.select({ seq: event.seq, type: event.type }).from(event).where(eq(event.accountId, me)).orderBy(asc(event.seq)).all();
		expect(before.length).toBeGreaterThan(0);
		const file = JSON.parse(JSON.stringify(exportJson(app)));
		importReplace(app, file);
		const after = db.select({ seq: event.seq, type: event.type }).from(event).where(eq(event.accountId, me)).orderBy(asc(event.seq)).all();
		expect(after.slice(0, before.length)).toEqual(before);
	});
	it('a delete still waiting stays waiting; one whose time passed comes back archived', () => {
		const later = withField('Old habit', false).id;
		const passed = withField('Older habit', false).id;
		const soon = new Date(Date.now() + 3600_000);
		db.update(habit).set({ archived: true, deleteAfter: soon }).where(eq(habit.id, later)).run();
		db.update(habit).set({ archived: true, deleteAfter: new Date(Date.now() - 1000) }).where(eq(habit.id, passed)).run();
		importReplace(app, JSON.parse(JSON.stringify(exportJson(app))));
		const row = (id: string) => db.select({ archived: habit.archived, deleteAfter: habit.deleteAfter }).from(habit).where(eq(habit.id, id)).get()!;
		expect(row(later).deleteAfter?.getTime()).toBe(Math.floor(soon.getTime() / 1000) * 1000);
		expect(row(passed)).toEqual({ archived: true, deleteAfter: null });
	});
});

describe('Sharing a new version (coach)', () => {
	it('starts from what was sent last, without the questions whose fields are gone', () => {
		const { id, metricId } = withField('Squat day', false, 20);
		const sc = shareContext(me, id)!;
		expect(shareStartFor(me, id, sc).name).toBe('Squat day');
		const sent = sharedFile(me, id, { name: 'Squat day, block 1', description: 'Three weeks.', numbers: [{ label: 'Starting minutes', metrics: [metricId], default: 20 }] });
		if ('error' in sent) throw new Error(sent.error);
		keepShared(me, id, sent.form);
		const next = shareStartFor(me, id, shareContext(me, id)!);
		expect(next).toMatchObject({ name: 'Squat day, block 1', description: 'Three weeks.' });
		expect(next.numbers.map((n) => n.label)).toEqual(['Starting minutes']);
		// A field that isn't there any more takes its question with it.
		const gone = { ...sc, metrics: [] };
		expect(shareStartFor(me, id, gone).numbers).toEqual([]);
	});
});
