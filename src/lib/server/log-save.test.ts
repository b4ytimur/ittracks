// Saving a finished log again, and one of a past day that went meanwhile, against a real (in-memory) database and the log
// page's own actions: the time it was done stays, a corrected value moves its level and the answer says to which, and a
// day settled away while its page was open is made again.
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
import { addDays } from '#lib/engine/dates.ts';
import { appActor } from './core/actor';
import { buildDay, emptyDayAgain, occurrenceFor } from './core/day';
import { runAction } from './core/actions';
import { revOf } from '#lib/logrev.ts';
import { contentOf } from './stale';
import { actions } from '../../routes/(app)/log/[id]/+page.server';

let me: string;
let today: string;
const d = (n: number) => addDays(today, n);
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();

async function save(id: string, payload: object) {
	const body = new FormData();
	body.set('payload', JSON.stringify(payload));
	const event = { request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, params: { id }, cookies: { get: () => undefined } };
	return (await (actions.save as unknown as (e: unknown) => Promise<unknown>)(event)) as { saved?: boolean; status?: number | string; level?: string };
}

/** Minutes a day with a Minimum, a Target and a Stretch, or a habit on Mondays only. */
function minutes(name: string, onlyMondays = false) {
	const m = randomUUID();
	const taskId = saveTask(me, null, taskForm.parse({ name: `${name} task`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Minutes', type: 'duration', unit: 'min', repeats: false }], parts: [] }))!;
	const [v, slot] = [randomUUID(), randomUUID()];
	const schedule = onlyMondays ? { kind: 'weekly', days: { 1: v } } : { kind: 'interval', every: 1, start: d(-20), variantId: v };
	const id = saveHabit(
		me,
		null,
		habitForm.parse({ name, direction: 'build', startDate: d(-20), levels: { enabled: true, minimum: '', target: '', stretch: '' }, variants: [{ id: v, name: 'Main', slots: [{ id: slot, taskId, fillRule: null, sets: null, targets: { [m]: 30 }, minTargets: { [m]: 15 }, stretchTargets: { [m]: 45 } }] }], schedule }),
		today
	)!;
	return { id, body: (n: number, level: string, bases: string[]) => ({ finish: true, stay: true, notes: '', level, bases, entries: [{ taskId, path: slot, values: { [m]: n } }] }) };
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('log-save', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
});

describe('a finished log saved again', () => {
	it('keeps the time it was done, and the next change grows from the level the answer says', async () => {
		const h = minutes('Zone two');
		runAction(appActor(me), 'log_value', { habit: h.id, value: 30, field: 'Minutes' });
		const done = rowOn(h.id, today)!;
		expect(done.status).toBe('done');
		const at = new Date(Date.now() - 3 * 3600_000);
		at.setMilliseconds(0);
		db.update(occurrence).set({ finishedAt: at }).where(eq(occurrence.id, done.id)).run();
		const less = h.body(20, 'target', [revOf(contentOf(rowOn(h.id, today)!))]);
		const a = await save(done.id, less);
		expect(a).toMatchObject({ saved: true, level: 'minimum' });
		expect(rowOn(h.id, today)!.finishedAt).toEqual(at);
		// What the page keeps as the version its next save grows from.
		const now = revOf({ entries: less.entries, notes: '', level: a.level as 'minimum' });
		expect(await save(done.id, h.body(28, 'minimum', [now]))).toMatchObject({ saved: true, level: 'minimum' });
		expect(await save(done.id, h.body(29, 'target', [revOf({ entries: less.entries, notes: '', level: 'target' })]))).toMatchObject({ status: 409 });
	});
});

describe('a Stretch day corrected to less than counts', () => {
	it('is open again and aims for its Target, so reaching that finishes it', async () => {
		const h = minutes('Rowing');
		const log = (value: number) => runAction(appActor(me), 'log_value', { habit: h.id, value, field: 'Minutes', mode: 'set' });
		log(50);
		const done = rowOn(h.id, today)!;
		expect(done).toMatchObject({ status: 'done', level: 'stretch' });
		const base = revOf(contentOf(done));
		expect(await save(done.id, h.body(5, 'stretch', [base]))).toMatchObject({ saved: true, status: 'due', level: 'target' });
		expect(rowOn(h.id, today)).toMatchObject({ status: 'due', level: null });
		log(31);
		expect(rowOn(h.id, today)).toMatchObject({ status: 'done', level: null });
	});
});

describe('a past day that went while its page was open', () => {
	it('is made again by its Finish, under the same id', async () => {
		const h = minutes('Speaking', true);
		// A day in the last week it wasn't due.
		const date = [d(-2), d(-3)].find((x) => new Date(`${x}T12:00:00Z`).getUTCDay() !== 1)!;
		const actor = appActor(me);
		const opened = occurrenceFor(actor, buildDay(actor, h.id, date), { extra: true });
		settleAll(me, today);
		expect(rowOn(h.id, date)).toBeUndefined();
		expect(await save(opened.id, { ...h.body(30, 'target', [revOf({ entries: [], notes: '', level: 'target' })]), variant: opened.variantId })).toMatchObject({ saved: true, status: 'done' });
		expect(rowOn(h.id, date)).toMatchObject({ id: opened.id, status: 'done' });
		expect(db.select().from(entry).where(eq(entry.occurrenceId, opened.id)).all()).toHaveLength(1);
		expect(emptyDayAgain(actor, randomUUID())).toBeNull();
	});
});
