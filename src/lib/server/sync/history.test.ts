// Which event about a day came last, when some came from another device, and what an Undo takes from that.
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { habitForm, taskForm } from '#lib/forms.ts';
import { createCapture } from '#lib/sync/capture.ts';
import { begin } from '#lib/sync/engine.ts';
import { formatHlc } from '#lib/sync/hlc.ts';
import { createAccount } from '../auth';
import { db, sqlite } from '../db';
import { entry, event, occurrence } from '../db/schema';
import { saveHabit } from '../repo/habits';
import { saveTask } from '../repo/tasks';
import { loadToday, userToday } from '../today';
import { syncDb } from './sync-db';
import { TABLES } from './tables';
import { appActor, type Actor } from '../core/actor';
import { lastEventOn, markedVia, startedEarlyOn } from '../core/events';
import { doneOcc, reopenOcc, undoClears } from '../core/log';

let me: string;
let app: Actor;
let today: string;
const metric = randomUUID();
let read: string;
let walk: string;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('event-order', 'correct horse battery');
	app = appActor(me);
	today = userToday(me);
	const task = (name: string) => saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: name === 'Read' ? [{ id: metric, name: 'Pages', type: 'count', repeats: false }] : [], parts: [] }))!;
	read = task('Read');
	walk = task('Walk');
});

/** A habit with one Slot, planned for today. */
function habitWith(name: string) {
	const v = randomUUID();
	const slot = { id: randomUUID(), taskId: read, fillRule: null, sets: null, targets: { [metric]: 20 } };
	const id = saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: [slot] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } }), today)!;
	loadToday(me, today);
	return { id, slot: slot.id };
}
const dayOf = (habitId: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, today))).get()!;
const entriesOf = (habitId: string) => db.select({ task: entry.taskId, path: entry.path, values: entry.values }).from(entry).where(eq(entry.occurrenceId, dayOf(habitId).id)).all();
/** One that came in: `hlc` is when it was, and it is written after every other here. */
const add = (habitId: string, type: string, data: Record<string, unknown>, hlc: string | null) => db.insert(event).values({ accountId: me, at: new Date(), type, habitId, date: today, source: 'app', data, hlc }).run();

describe('the last event about a day', () => {
	it('is the one with the latest clock, however late another arrived', () => {
		add('h1', 'occurrence.done', { via: 'routine-day' }, '2');
		add('h1', 'occurrence.reopened', {}, '1');
		expect(markedVia(me, 'h1', today)).toBe('routine-day');
		add('h1', 'plan.changed', { what: 'unearly' }, '4');
		add('h1', 'plan.changed', { what: 'early' }, '3');
		expect(startedEarlyOn(me, 'h1', today)).toBe(false);
	});
	it('is one made here that has no clock yet, and of those the newest', () => {
		add('h2', 'occurrence.done', { n: 1 }, null);
		add('h2', 'occurrence.done', { n: 2 }, null);
		add('h2', 'occurrence.done', { n: 3 }, '9');
		expect(lastEventOn(me, 'h2', today, ['occurrence.done'])?.data.n).toBe(2);
	});
	it('is none of those from before this device synced, once another came', () => {
		add('h3', 'occurrence.done', { n: 1 }, null);
		const own = syncDb(sqlite);
		createCapture(own, TABLES).install();
		begin(own, TABLES, { device: 'a'.repeat(32), group: 'c'.repeat(32), schema: 1 });
		own.run('UPDATE sync_ctl SET capture = 0');
		add('h3', 'occurrence.done', { n: 2 }, formatHlc({ ms: 1, ctr: 0 }, 'b'.repeat(32)));
		expect(lastEventOn(me, 'h3', today, ['occurrence.done'])?.data.n).toBe(2);
	});
});

describe('an Undo that is not told how the day was logged', () => {
	it('empties a log one tap filled', () => {
		const { id } = habitWith('One tap');
		doneOcc(app, dayOf(id), 'targets', null);
		expect(entriesOf(id)).toHaveLength(1);
		expect(undoClears(app, dayOf(id))).toBe(true);
	});
	it('keeps what the log holds when that came from somewhere else since', () => {
		const { id } = habitWith('Two devices');
		doneOcc(app, dayOf(id), 'targets', null);
		db.update(entry).set({ values: { [metric]: 35 } }).where(eq(entry.occurrenceId, dayOf(id).id)).run();
		expect(undoClears(app, dayOf(id))).toBe(false);
	});
	it('after Fill the rest, keeps what another Task logged in that place', () => {
		const { id, slot } = habitWith('Swapped');
		const day = dayOf(id).id;
		// The Slot held Walk earlier today.
		db.insert(entry).values({ id: randomUUID(), occurrenceId: day, taskId: walk, path: slot, values: { done: true }, sortOrder: 0 }).run();
		doneOcc(app, dayOf(id), 'same', null);
		expect(entriesOf(id).map((e) => [e.task, e.path])).toEqual([[walk, slot], [read, slot]]);
		reopenOcc(app, dayOf(id), undoClears(app, dayOf(id)));
		expect(entriesOf(id)).toEqual([{ task: walk, path: slot, values: { done: true } }]);
	});
});
