// The app's own saves with every table that syncs being recorded: a save sends what the user changed,
// whatever else it wrote, and looking at a page sends nothing.
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { addDays } from '#lib/engine/dates.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { createCapture } from '#lib/sync/capture.ts';
import { plainCodec } from '#lib/sync/codec.ts';
import { begin, createEngine, type Engine } from '#lib/sync/engine.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { MIN_READER } from '#lib/sync/manifest.ts';
import { memoryStore } from '#lib/sync/memory-store.ts';
import type { Capture, Change } from '#lib/sync/types.ts';
import { createAccount } from '../auth';
import { appActor } from '../core/actor';
import { exportJson, importReplace } from '../core/export';
import { writeDayNote, writeLogNote } from '../core/log';
import { db, sqlite } from '../db';
import { renameHabit } from '../habit-actions';
import { occurrenceIdOf } from '../ids';
import { saveDayNote } from '../journal';
import { rekeyOccurrences } from '../rekey';
import { deleteHabit, getHabitForm, saveHabit } from '../repo/habits';
import { deleteTask, getTaskForm, saveTask } from '../repo/tasks';
import { getSettings, getViews, saveSettings, saveViews } from '../settings';
import { getStats, saveStats } from '../stats';
import { loadToday, quickDone, reopen, settleAll, userToday } from '../today';
import { setMarks } from '../worked-out';
import { marksOf } from './days';
import { syncDb } from './sync-db';
import { TABLES } from './tables';

let me: string;
let today: string;
let start: string;
let task: string;
/** A Task with a Metric and a step of its own. */
let circuit: string;
let habit: string;
let engine: Engine;
let capture: Capture;
const files = memoryStore();
const group = 'c'.repeat(32);
const log = createSyncLog({ store: files, codec: plainCodec, group });
const read = new Set<string>();

/** What goes out for what `edit` does. */
async function sent(edit: () => unknown): Promise<Omit<Change, 'hlc'>[]> {
	await edit();
	await engine.publish();
	const out: Omit<Change, 'hlc'>[] = [];
	for await (const s of log.pull('b'.repeat(32), 1, (_, seq) => read.has(String(seq)))) {
		if (s.kind === 'held') throw new Error(s.why);
		read.add(String(s.seq));
		out.push(...s.changes.map(({ hlc: _, ...c }) => c));
	}
	return out;
}
const look = () => {
	settleAll(me, today);
	loadToday(me, today);
};

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	db.transaction((tx) => rekeyOccurrences(tx));
	me = await createAccount('sync-writers', 'correct horse battery');
	today = userToday(me);
	start = addDays(today, -3);
	task = saveTask(me, null, taskForm.parse({ name: 'Push-up', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;
	circuit = saveTask(me, null, taskForm.parse({ name: 'Circuit', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: randomUUID(), name: 'Rounds', type: 'count', repeats: true }], parts: [{ kind: 'step', id: randomUUID(), name: 'Warm-up' }] }))!;
	const v = randomUUID();
	const slots = [{ id: randomUUID(), taskId: task, fillRule: null, sets: null, targets: {}, minTargets: {}, stretchTargets: {} }];
	habit = saveHabit(me, null, habitForm.parse({ name: 'Train', direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots }], schedule: { kind: 'interval', every: 1, start, variantId: v } }), today)!;
	const own = syncDb(sqlite);
	capture = createCapture(own, TABLES);
	capture.install();
	engine = createEngine({ db: own, capture, tables: TABLES, log, accountId: me, schema: 1, minReader: MIN_READER, clock: Date.now });
	begin(own, TABLES, { device: 'a'.repeat(32), group, schema: 1 });
});

describe('what the app sends', () => {
	it('is nothing for the days it works out itself', async () => {
		expect(await sent(look)).toEqual([]);
		expect(sqlite.prepare('SELECT count(*) AS n FROM occurrence').get()).not.toEqual({ n: 0 });
	});
	it('is nothing for a form saved as it was', async () => {
		expect(await sent(() => saveHabit(me, habit, getHabitForm(me, habit)!, today))).toEqual([]);
		expect(await sent(() => saveTask(me, task, getTaskForm(me, task)!))).toEqual([]);
	});
	it('is the one cell a rename changed', async () => {
		expect(await sent(() => renameHabit(me, habit, 'Lift'))).toEqual([{ table: 'habit', op: 'upd', key: [habit], cells: { name: 'Lift' } }]);
	});
	it('is a day with what it was logged against, and then that it was emptied', async () => {
		const id = occurrenceIdOf(habit, today);
		/** The day's cells over all its changes: each goes with the time it was last written. */
		const cellsOf = (changes: Omit<Change, 'hlc'>[]) => {
			for (const c of changes) expect(c).toMatchObject({ table: 'occurrence', op: 'upd', key: [id], ident: { habit_id: habit, date: today } });
			return Object.assign({}, ...changes.map((c) => c.cells));
		};
		expect(cellsOf(await sent(() => quickDone(id, null)))).toMatchObject({ $did: { status: 'done', finished_at: expect.any(Number), level: null }, variant_id: expect.any(String), $entries: [{ task_id: task, values: '{"done":true}' }] });
		expect(cellsOf(await sent(() => reopen(id, true)))).toMatchObject({ $did: null, $entries: null });
		expect(await sent(look)).toEqual([]);
	});
	it('is a note, once', async () => {
		expect(await sent(() => saveDayNote(me, today, 'Slept well'))).toEqual([{ table: 'day_note', op: 'ins', key: [today], cells: { text: 'Slept well', updated_at: expect.any(Number) } }]);
		expect(await sent(() => saveDayNote(me, today, ''))).toEqual([{ table: 'day_note', op: 'del', key: [today] }]);
	});
	it('is one setting, though a save writes all of them', async () => {
		const set = (cells: Record<string, unknown>) => [{ table: 'settings', op: 'upd', key: [], cells }];
		expect(await sent(() => saveSettings(me, getSettings(me)))).toEqual([]);
		expect(await sent(() => saveSettings(me, { dayNote: true, timeZone: 'Asia/Tokyo' }))).toEqual(set({ '["dayNote"]': [true] }));
		expect(await sent(() => saveSettings(me, { dayNote: false }))).toEqual(set({ '["dayNote"]': null }));
		expect(await sent(() => saveViews(me, getViews(me)))).toEqual([]);
		expect(await sent(() => saveViews(me, { ...getViews(me), startPage: 'habits' }))).toEqual(set({ '["views","startPage"]': ['habits'] }));
		expect(await sent(() => saveStats(me, getStats(me)))).toEqual([]);
	});
	it('is what happened, once: a note saved, and that it was', async () => {
		const note = await sent(() => writeDayNote(appActor(me), { date: start, text: 'Slept well' }));
		expect(note.map((c) => [c.table, c.op])).toEqual([['day_note', 'ins'], ['event', 'ins']]);
		expect(note[1]).toMatchObject({ key: [expect.any(String)], cells: { type: 'note.saved', date: start, source: 'app' } });
		expect(note[1].cells).not.toHaveProperty('seq');
	});
	it('is only that it was done for the whole account put back from its own export', async () => {
		const actor = appActor(me);
		// With what was logged on a habit that is gone, which waits for it.
		const v = randomUUID();
		const made = { id: '' };
		await sent(() => (made.id = saveHabit(me, null, habitForm.parse({ name: 'Gone', direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v } }), today)!));
		await sent(() => writeLogNote(actor, { habit: made.id, date: today, text: 'So long' }));
		await sent(() => deleteHabit(me, made.id));
		setMarks(marksOf(capture, me));
		onTestFinished(() => setMarks(null));
		const events = () => sqlite.prepare('SELECT uid, hlc FROM event ORDER BY seq').all();
		const before = events();
		expect(await sent(() => importReplace(actor, JSON.parse(JSON.stringify(exportJson(actor)))))).toEqual([{ table: 'event', op: 'ins', key: [expect.any(String)], cells: expect.objectContaining({ type: 'data.imported' }) }]);
		expect(events().slice(0, -1)).toEqual(before);
	});
	it('is only the Task when a Task goes with its steps and Metrics', async () => {
		expect(await sent(() => deleteTask(me, circuit))).toEqual([{ table: 'task', op: 'del', key: [circuit] }]);
	});
	it('is only the habit when a habit goes with everything in it', async () => {
		expect(await sent(() => deleteHabit(me, habit))).toEqual([{ table: 'habit', op: 'del', key: [habit] }]);
	});
});
