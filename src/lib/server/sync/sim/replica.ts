// One device of a simulated group: a real database (every migration, the real triggers and engine) in
// memory, with a clock of its own that a test can set wrong, and a crash a test can plan.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { createCapture } from '#lib/sync/capture.ts';
import { plainCodec } from '#lib/sync/codec.ts';
import { begin, createEngine, join, type Engine } from '#lib/sync/engine.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import type { BlobStore, Capture, Change, SyncDb, SyncTuning, Version } from '#lib/sync/types.ts';
import * as schema from '../../db/schema';
import { occurrenceIdOf } from '../../ids';
import { rekeyOccurrences } from '../../rekey';
import { putSnapshot, takeSnapshot } from '../snapshot';
import { syncDb } from '../sync-db';
import { ANY, put as putRow } from './any-row';
import { START_SETTINGS } from './settings';
import { isOld, NEW, OLD, takeBack, type AppVersion } from './versions';
import { ACCOUNT, DATES, deviceId, GROUP, HABITS, START, TASKS } from './world';

export * from './world';
export { NEW, OLD } from './versions';
const once = <T>(make: () => T) => {
	let had: { made: T } | undefined;
	return () => (had ??= { made: make() }).made;
};

/** The data every device starts from: three habits (one in another), two Tasks, a logged day, a day only worked out, a day note, settings, and a few rows of everything else. */
const made = once(() => {
	const sqlite = new Database(':memory:');
	sqlite.pragma('foreign_keys = ON');
	const db = drizzle(sqlite, { schema });
	migrate(db, { migrationsFolder: './drizzle' });
	db.transaction((tx) => rekeyOccurrences(tx));
	db.insert(schema.account).values({ id: ACCOUNT, username: 'sim', passwordHash: 'x' }).run();
	for (const id of TASKS) db.insert(schema.task).values({ id, accountId: ACCOUNT, name: id }).run();
	for (const [i, id] of HABITS.entries()) db.insert(schema.habit).values({ id, accountId: ACCOUNT, name: id, direction: 'build', startDate: '2026-11-01', schedule: { kind: 'interval', every: 1 }, sortOrder: i, parentId: i === 2 ? HABITS[0] : null }).run();
	const day = occurrenceIdOf(HABITS[0], DATES[0]);
	db.insert(schema.occurrence).values({ id: day, habitId: HABITS[0], date: DATES[0], status: 'done', finishedAt: new Date(START - 86_400_000), notes: 'from before' }).run();
	db.insert(schema.entry).values({ id: 'entry-1', occurrenceId: day, taskId: TASKS[0], values: { reps: 5 }, path: 's1' }).run();
	db.insert(schema.occurrence).values({ id: occurrenceIdOf(HABITS[1], DATES[0]), habitId: HABITS[1], date: DATES[0], status: 'missed' }).run();
	db.insert(schema.dayNote).values({ accountId: ACCOUNT, date: DATES[0], text: 'from before', updatedAt: new Date(START) }).run();
	db.insert(schema.settings).values({ accountId: ACCOUNT, data: START_SETTINGS }).run();
	for (const t of ANY) for (const n of [1, 2]) if (!['habit', 'day_note'].includes(t)) putRow(sqlite, t, `${t}-from-before-${n}`, n);
	sqlite.exec(`CREATE TABLE sim_clock (ms INTEGER NOT NULL); INSERT INTO sim_clock VALUES (${START})`);
	const out = sqlite.serialize();
	sqlite.close();
	return out;
});
/** The same from before the made-up migration, and that migration. What it adds is as a migration leaves it, on every device. */
const old = once(() => {
	const sqlite = new Database(made());
	const forward = takeBack(sqlite);
	const image = sqlite.serialize();
	sqlite.close();
	return { image, forward };
});
/** Updates a database file from before it, with what waited to be sent and what the engine keeps. */
const bringForward = (sqlite: Database.Database) => sqlite.transaction(() => old().forward.forEach((sql) => sqlite.exec(sql)))();

export class Crash extends Error {}
/** Where the power goes: at the nth write to the database, just before a file is written, or just after. */
export type CrashPoint = number | 'before file' | 'after file';

export interface Replica {
	i: number;
	sqlite: Database.Database;
	db: SyncDb;
	engine: Engine;
	capture: Capture;
	/** Every change stamped here, also one lost in a crash. */
	said: Change[];
	/** Turns this device's clock. */
	setClock(ms: number): void;
	/** Has the power go during the next publish or pull. Null calls it off. */
	crashAt(point: CrashPoint | null): void;
	/** Starts the app again on the same database. */
	restart(): void;
	/** Which version of the app it runs. */
	version: AppVersion;
	/** Updates the app, from the old version to the new one. */
	update(): void;
	/** The database file, as a backup or a copy of the disk has it. */
	image(): Buffer;
	/** Puts a snapshot in the store. */
	snapshot(): Promise<void>;
	/** Removes what nobody needs any more from the store. */
	tidy(): Promise<void>;
	/** Starts from the latest snapshot in the store, under this id. */
	join(device: string): ReturnType<typeof join>;
	close(): void;
}

/**
 * `image`: a database that was in the group already, under the id in it. `joins`: one that isn't in it yet. `version`:
 * the one it runs; given, everyone started from the data of the old one. `before`: what happens just before it starts over.
 */
export function openReplica(i: number, store: BlobStore, now = START, { image, joins, version, before, ...o }: Partial<Version> & { tuning?: SyncTuning; newDevice?: () => string; image?: Buffer; joins?: boolean; version?: AppVersion; before?: () => Promise<void> } = {}): Replica {
	const sqlite = new Database(image ?? (version ? old().image : made()));
	sqlite.pragma('foreign_keys = ON');
	if (version !== OLD && isOld(sqlite)) bringForward(sqlite);
	let clock = now;
	let crash: CrashPoint | null = null;
	const reach = (point: 'write' | CrashPoint) => {
		if (point === 'write' ? typeof crash === 'number' && crash-- <= 0 : point === crash) throw new Crash('crash');
	};
	const real = syncDb(sqlite);
	const said: Change[] = [];
	const db: SyncDb = {
		...real,
		run(sql, params) {
			reach('write');
			if (sql.startsWith('INSERT INTO sync_ready')) said.push(JSON.parse(params![0] as string));
			return real.run(sql, params);
		}
	};
	const crashing: BlobStore = {
		...store,
		put: async (name, bytes) => {
			reach('before file');
			await store.put(name, bytes);
			reach('after file');
		},
		remove: async (name) => {
			reach('before file');
			await store.remove(name);
			reach('after file');
		}
	};
	const log = createSyncLog({ store: crashing, codec: plainCodec, group: GROUP, tuning: o.tuning });
	const put = (bytes: Uint8Array) => putSnapshot(sqlite, r.version.tables, ACCOUNT, bytes, (from) => void (r.version === NEW && isOld(from) && bringForward(from)));
	const partsOf = (v: AppVersion) => ({ db, capture: createCapture(db, v.tables, '(SELECT ms FROM sim_clock)'), log, accountId: ACCOUNT, clock: () => clock, startOver: { before, put }, ...v, ...o });
	const parts = partsOf(version ?? NEW);
	const setClock = (ms: number) => {
		clock = ms;
		sqlite.prepare('UPDATE sim_clock SET ms = ?').run(ms);
	};
	parts.capture.install();
	if (!image && !joins) begin(db, parts.tables, { device: deviceId(i), group: GROUP, schema: parts.schema });
	setClock(now);
	const run = (v: AppVersion) => {
		const p = partsOf(v);
		p.capture.install();
		[r.version, r.capture, r.engine] = [v, p.capture, createEngine(p)];
	};
	const r: Replica = {
		i,
		sqlite,
		db,
		version: version ?? NEW,
		engine: createEngine(parts),
		capture: parts.capture,
		said,
		setClock,
		crashAt: (point) => (crash = point),
		restart() {
			crash = null;
			run(r.version);
		},
		update() {
			if (r.version === NEW) return;
			bringForward(sqlite);
			run(NEW);
		},
		image: () => sqlite.serialize(),
		snapshot: () => r.engine.putSnapshot(() => takeSnapshot(sqlite, r.version.tables)),
		tidy: () => r.engine.tidy(() => takeSnapshot(sqlite, r.version.tables)),
		join: (device) => join(partsOf(r.version), { device, group: GROUP }, put),
		close: () => sqlite.close()
	};
	return r;
}
