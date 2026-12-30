// The whole app on one simulated device: its own database with every migration, sync on, and what the app
// works out by itself worked out by its real code (today.ts, rollup.ts). Tests act on it as a person would.
import Database from 'better-sqlite3';
import { writeFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { habitForm, taskForm, type ScheduleForm } from '#lib/forms.ts';
import { createCapture } from '#lib/sync/capture.ts';
import { plainCodec } from '#lib/sync/codec.ts';
import { begin, createEngine, join, type Engine } from '#lib/sync/engine.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { MIN_READER } from '#lib/sync/manifest.ts';
import { TUNING, type BlobStore, type Capture, type Change, type Deriver, type SyncDb } from '#lib/sync/types.ts';
import { appActor, type Actor } from '../../core/actor';
import { db as current, setConnection, type Conn } from '../../db';
import * as schema from '../../db/schema';
import { rekeyOccurrences } from '../../rekey';
import { saveHabit } from '../../repo/habits';
import { saveTask } from '../../repo/tasks';
import { saveSettings } from '../../settings';
import { userToday } from '../../today';
import { setMarks } from '../../worked-out';
import { daysDeriver, marksOf } from '../days';
import { putSnapshot, takeSnapshot } from '../snapshot';
import { syncDb } from '../sync-db';
import { TABLES } from '../tables';
import { ACCOUNT, deviceId, GROUP } from './world';

/** A Monday morning. */
export const MONDAY = Date.UTC(2026, 11, 14, 9);
const FROM = '2026-12-07';

/** What everyone starts with. By name, so that a failing history reads well. */
export interface World {
	habits: Record<HabitName, string>;
	/** The number field of Water's Task. */
	glasses: string;
}
export const HABIT_NAMES = ['water', 'read', 'run', 'lift', 'morning', 'meditate', 'floss', 'health'] as const;
export type HabitName = (typeof HABIT_NAMES)[number];

const conn = (sqlite: Database.Database): Conn => ({ sqlite, path: sqlite.name, db: drizzle(sqlite, { schema }), close: () => sqlite.close() });

/** Habits of every kind of schedule, some in a group (health) and some in a routine (morning), a week old. */
function makeWorld(): World {
	let n = 0;
	const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
	current.insert(schema.account).values({ id: ACCOUNT, username: 'sim', passwordHash: 'x' }).run();
	saveSettings(ACCOUNT, { timeZone: 'UTC', dayStart: '00:00' });
	const glasses = id();
	const water = saveTask(ACCOUNT, null, taskForm.parse({ name: 'Water', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: glasses, name: 'Glasses', type: 'number', repeats: false }], parts: [] }))!;
	const make = (name: string, schedule: (v: string[]) => ScheduleForm, more: Record<string, unknown> = {}, variants = 1, slots: unknown[] = []) => {
		const v = Array.from({ length: variants }, id);
		return saveHabit(ACCOUNT, null, habitForm.parse({ name, direction: 'build', startDate: FROM, variants: v.map((x, i) => ({ id: x, name: `V${i + 1}`, slots })), schedule: schedule(v), ...more }), FROM)!;
	};
	const every = (days: number) => ([variantId]: string[]): ScheduleForm => ({ kind: 'interval', every: days, start: FROM, variantId });
	const health = saveHabit(ACCOUNT, null, habitForm.parse({ name: 'health', direction: 'build', startDate: FROM, variants: [], schedule: { kind: 'group', target: null, minimum: 1 } }), FROM)!;
	const morning = make('morning', every(1));
	return {
		glasses,
		habits: {
			health,
			morning,
			water: make('water', every(1), { parentId: health, levels: { enabled: true } }, 1, [{ id: id(), taskId: water, fillRule: null, sets: null, targets: { [glasses]: 3 }, minTargets: { [glasses]: 1 } }]),
			read: make('read', ([v]) => ({ kind: 'weekly', days: { 1: v, 3: v, 5: v } }), { parentId: health }),
			run: make('run', ([variantId]) => ({ kind: 'frequency', times: 3, period: 'week', variantId })),
			lift: make('lift', (v) => ({ kind: 'rotation', step: 'variant', order: v.map((variantId) => ({ variantId, restDays: 1 })), onMiss: 'wait', weekdays: [], start: FROM }), {}, 2),
			meditate: make('meditate', ([variantId]) => ({ kind: 'follow', variantId, on: null }), { parentId: morning }),
			floss: make('floss', every(2), { parentId: morning })
		}
	};
}

/** Whose database the app uses. */
let entered: { conn: Conn; capture: Capture } | null = null;
function enter<T>(who: typeof entered, fn: () => T): T {
	const before = entered;
	const set = (e: typeof entered) => {
		entered = e;
		setConnection(e?.conn ?? null);
		setMarks(e && marksOf(e.capture, ACCOUNT));
	};
	set(who);
	try {
		return fn();
	} finally {
		set(before);
	}
}

let start: { bytes: Buffer; world: World } | null = null;
function template() {
	if (start) return start;
	const sqlite = new Database(':memory:');
	sqlite.pragma('foreign_keys = ON');
	const c = conn(sqlite);
	setConnection(c);
	migrate(c.db, { migrationsFolder: './drizzle' });
	c.db.transaction((tx) => rekeyOccurrences(tx));
	const world = makeWorld();
	sqlite.exec(`CREATE TABLE sim_clock (ms INTEGER NOT NULL); INSERT INTO sim_clock VALUES (${MONDAY})`);
	start = { bytes: sqlite.serialize(), world };
	setConnection(null);
	c.close();
	return start;
}

export interface AppCopy {
	i: number;
	world: World;
	sqlite: Database.Database;
	db: SyncDb;
	capture: Capture;
	engine: Engine;
	actor: Actor;
	/** Every change stamped here. */
	said: Change[];
	/** Runs `fn` as this device: its database is the one the app uses. */
	as<T>(fn: () => T): T;
	today(): string;
	setClock(ms: number): void;
	/** Puts what this device shares in the store, for a new one to start from. */
	snapshot(): Promise<void>;
	/** Removes what is in one from the store, for the others to start over from if they don't have it. */
	tidy(): Promise<void>;
	/** Starts from the latest one. */
	join(): ReturnType<typeof join>;
	close(): void;
}

/** `file`: kept there, as the app's own database is; else in memory. `joins`: it isn't in the group yet. */
export function openApp(i: number, store: BlobStore, { file, joins }: { file?: string; joins?: boolean } = {}): AppCopy {
	let ids = 0;
	const { bytes, world } = template();
	if (file) writeFileSync(file, bytes);
	const sqlite = new Database(file ?? bytes);
	sqlite.pragma('journal_mode = WAL');
	sqlite.pragma('foreign_keys = ON');
	const c = conn(sqlite);
	const real = syncDb(sqlite);
	const said: Change[] = [];
	const db: SyncDb = {
		...real,
		run(sql, params) {
			if (sql.startsWith('INSERT INTO sync_ready')) said.push(JSON.parse(params![0] as string));
			return real.run(sql, params);
		}
	};
	const capture = createCapture(db, TABLES, '(SELECT ms FROM sim_clock)');
	const as = <T>(fn: () => T): T => enter({ conn: c, capture }, fn);
	const today = () => as(() => userToday(ACCOUNT));
	const days = daysDeriver(ACCOUNT, () => userToday(ACCOUNT));
	const derive: Deriver = { complete: (rows) => as(() => days.complete!(rows)), scope: (news) => as(() => days.scope(news)), run: (scopes) => as(() => days.run(scopes as Parameters<typeof days.run>[0])) };
	const device = deviceId(i);
	const put = (bytes: Uint8Array) => putSnapshot(sqlite, TABLES, ACCOUNT, bytes, () => {});
	const take = () => takeSnapshot(sqlite, TABLES);
	const rest = { derive, startOver: { put }, newDevice: () => deviceId(1000 * (i + 1) + ids++), tuning: { ...TUNING, tidy: { after: 2, graceMs: 0 } } };
	const parts = { db, capture, tables: TABLES, log: createSyncLog({ store, codec: plainCodec, group: GROUP }), accountId: ACCOUNT, schema: 1, minReader: MIN_READER, clock: () => Date.now(), ...rest };
	const engine = createEngine(parts);
	capture.install();
	if (!joins) begin(db, TABLES, { device, group: GROUP, schema: parts.schema });
	return {
		...{ i, world, sqlite, db, capture, engine, actor: appActor(ACCOUNT), said, as, today },
		setClock: (ms) => sqlite.prepare('UPDATE sim_clock SET ms = ?').run(ms),
		snapshot: () => engine.putSnapshot(take),
		tidy: () => engine.tidy(take),
		join: () => join(parts, { device, group: GROUP }, put),
		close: () => c.close()
	};
}
