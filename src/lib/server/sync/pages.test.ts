// Opening a page says nothing in a person's name. What the app writes by itself while it loads one is worked out from
// the rest (worksOut) or carried over from it (carriesOver); a device that hasn't heard of what someone did since would
// otherwise write over it by only being opened.
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { isRedirect } from '@sveltejs/kit';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { habitForm, taskForm, type ScheduleForm } from '#lib/forms.ts';
import { createCapture } from '#lib/sync/capture.ts';
import { plainCodec } from '#lib/sync/codec.ts';
import { begin, createEngine, type Engine } from '#lib/sync/engine.ts';
import { parseHlc } from '#lib/sync/hlc.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { MIN_READER } from '#lib/sync/manifest.ts';
import { memoryStore } from '#lib/sync/memory-store.ts';
import type { Change } from '#lib/sync/types.ts';
import { createAccount } from '../auth';
import { appActor } from '../core/actor';
import { logDone, writeLogNote } from '../core/log';
import { db, sqlite } from '../db';
import { tag } from '../db/schema';
import { occurrenceIdOf } from '../ids';
import { rekeyOccurrences } from '../rekey';
import { listAreas } from '../repo/areas';
import { saveCollection } from '../repo/collections';
import { saveHabit } from '../repo/habits';
import { addIdentity } from '../repo/identities';
import { saveTask } from '../repo/tasks';
import { changeTodo, loadTodos } from '../todos';
import { userToday } from '../today';
import { setMarks } from '../worked-out';
import { marksOf } from './days';
import { syncDb } from './sync-db';
import { TABLES } from './tables';

const PAGES = import.meta.glob<{ load?: (e: unknown) => unknown }>('/src/routes/**/+{page,layout}.server.ts');
/** The app's own pages, for someone who is signed in. */
const APP = '/src/routes/(app)';
const DAY = 86_400_000;
let me: string;
let engine: Engine;
/** When the pages are opened. */
let opened: number;
const sent: Change[] = [];
/** What goes in an address: by the name of the part, or for an `[id]` by the part before it. */
const PARAMS: Record<string, string> = {};

beforeAll(async () => {
	vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 14, 9) });
	migrate(db, { migrationsFolder: './drizzle' });
	db.transaction((tx) => rekeyOccurrences(tx));
	me = await createAccount('pages', 'correct horse battery');
	const today = userToday(me);
	const task = saveTask(me, null, taskForm.parse({ name: 'Push-up', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: randomUUID(), name: 'Reps', type: 'count', repeats: true }], parts: [] }))!;
	const make = (name: string, plan: (variantId: string) => ScheduleForm, more = {}) => {
		const v = randomUUID();
		const slots = [{ id: randomUUID(), taskId: task, fillRule: null, sets: null, targets: {}, minTargets: {}, stretchTargets: {} }];
		return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots }], schedule: plan(v), ...more }), today)!;
	};
	const morning = make('Morning', (variantId) => ({ kind: 'interval', every: 1, start: today, variantId }));
	const habit = make('Train', (variantId) => ({ kind: 'follow', variantId, on: null }), { parentId: morning });
	make('Run', (variantId) => ({ kind: 'frequency', times: 3, period: 'week', variantId }));
	logDone(appActor(me), { habit, date: today });
	writeLogNote(appActor(me), { habit, date: today, text: 'Went well' });
	changeTodo(me, { do: 'add', todo: { id: randomUUID(), text: 'Water the plants', date: today, by: false, time: null, someday: false, repeat: { kind: 'every', every: 1 }, items: [], at: Date.now() } }, today);
	const done = randomUUID();
	changeTodo(me, { do: 'add', todo: { id: done, text: 'Bins', date: today, by: false, time: null, someday: false, repeat: { kind: 'every', every: 1 }, items: [{ id: randomUUID(), text: 'paper' }], at: Date.now() } }, today);
	changeTodo(me, { do: 'set', id: done, set: { done: true } }, today);
	addIdentity(me, 'I am someone who trains');
	// The first page of all makes these, so they are there before anyone can connect a device.
	listAreas(me);
	const collection = saveCollection(me, null, { name: 'Pushes', parentId: null, filter: null, taskIds: [task] })!;
	Object.assign(PARAMS, { '[date]': today, '[habit]': habit, '[slug]': 'drink-water', habits: habit, library: task, collections: collection, log: occurrenceIdOf(habit, today), theme: 'new' });
	const own = syncDb(sqlite);
	const run: typeof own.run = (sql, params) => {
		if (sql.startsWith('INSERT INTO sync_ready')) sent.push(JSON.parse(params![0] as string));
		return own.run(sql, params);
	};
	const parts = { db: { ...own, run }, tables: TABLES, accountId: me, schema: 1, minReader: MIN_READER, clock: Date.now };
	const group = 'c'.repeat(32);
	const capture = createCapture(parts.db, TABLES);
	capture.install();
	engine = createEngine({ ...parts, capture, log: createSyncLog({ store: memoryStore(), codec: plainCodec, group }) });
	begin(own, TABLES, { device: 'a'.repeat(32), group, schema: 1 });
	setMarks(marksOf(capture, me));
	// Two days later nothing is as it was left: days are over, a to-do comes back, Stats was never open.
	vi.setSystemTime(Date.now() + 2 * DAY);
	opened = Date.now();
});
afterAll(() => {
	setMarks(null);
	vi.useRealTimers();
});

/** What goes to the other devices as something a person did just now. */
async function said() {
	sent.length = 0;
	await engine.publish();
	return sent.filter((c) => parseHlc(c.hlc)!.ms >= opened).map(({ table, op, key, cells }) => ({ table, op, key, cells: Object.keys(cells ?? {}) }));
}

it.each(Object.keys(PAGES).filter((path) => path.startsWith(APP)).map((path) => [path.slice(APP.length).replace(/\+(page|layout)\.server\.ts$/, ''), path]))('%s', async (address, path) => {
	const parts = address.split('/');
	const params = Object.fromEntries(parts.flatMap((p, i) => (p.startsWith('[') ? [[p.slice(1, -1), PARAMS[p] ?? PARAMS[parts[i - 1]]]] : [])));
	expect(Object.values(params), 'what goes in its address').not.toContain(undefined);
	const url = new URL(`http://x${address}`);
	const { load } = await PAGES[path]();
	try {
		await load?.({ locals: { account: { id: me, username: 'pages' } }, params, url, cookies: { get: () => undefined, set() {}, delete() {} }, request: new Request(url), depends() {}, untrack: (f: () => unknown) => f(), parent: async () => ({}), setHeaders() {} });
	} catch (e) {
		// Some only send you on to another page.
		if (!isRedirect(e)) throw e;
	}
	expect(await said()).toEqual([]);
});

it('is noticed when it does', async () => {
	loadTodos(me, userToday(me));
	expect(await said()).toEqual([]);
	setMarks(null);
	db.insert(tag).values({ id: 'x', accountId: me, name: 'x' }).run();
	expect(await said()).toHaveLength(1);
});
