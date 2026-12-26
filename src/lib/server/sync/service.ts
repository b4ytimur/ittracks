// Sync inside the app. A database that is in a group holds the engine's tables, and in them which group it is, whose
// data syncs and where the group's files are kept. For one that isn't, nothing here does anything. Boot uses it:
// recording stops before an update changes the tables and starts again after it, and the engine runs from then on
// until the server stops.
import { join } from 'node:path';
import { createCapture } from '#lib/sync/capture.ts';
import { plainCodec } from '#lib/sync/codec.ts';
import { createEngine, type EngineParts } from '#lib/sync/engine.ts';
import { httpStore, SyncError } from '#lib/sync/http-store.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { MIN_READER } from '#lib/sync/manifest.ts';
import type { Serving } from '#lib/sync/serve.ts';
import type { BlobStore } from '#lib/sync/types.ts';
import { keepBeforeRestore } from '../backups';
import type { Conn } from '../db';
import { account } from '../db/schema';
import { secretsBeside } from '../secrets';
import { userToday } from '../today';
import { setMarks } from '../worked-out';
import { daysDeriver, marksOf } from './days';
import { folderStore } from './folder-store';
import { startRounds, type Pace, type Rounds } from './rounds';
import { putSnapshot, takeSnapshot, upgradeSnapshot } from './snapshot';
import { syncDb } from './sync-db';
import { TABLES } from './tables';

/** Where a group's files are kept, as data: each kind makes a store from its own settings, and the secrets they name. */
const STORES = {
	/** `path`: where groups are kept, each in a folder of its own. */
	folder: (c: { path: string }, group: string): BlobStore => folderStore(join(c.path, group)),
	/** `url`: a server's address. `key`: the secret with this device's key on it. */
	server: (c: { url: string; key: string }, _: string, secret: (name: string) => string | null): BlobStore => httpStore({ url: c.url, key: secret(c.key) ?? '' })
};
type StoreKind = keyof typeof STORES;
export type StoreConfig = { [K in StoreKind]: { kind: K } & Parameters<(typeof STORES)[K]>[0] }[StoreKind];
export interface SyncConfig {
	/** Whose data syncs. */
	account: string;
	store: StoreConfig;
	/** This database is the one that keeps the store, so it also removes the old files. */
	keeps?: boolean;
}

const CONFIG = 'config';
const LEFT = 'left';
/** Whether the engine's tables are here. */
const installed = ({ sqlite }: Conn) => !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sync_meta'").get();
function metaOf(conn: Conn, key: string) {
	if (!installed(conn)) return null;
	const value = conn.sqlite.prepare('SELECT value FROM sync_meta WHERE key = ?').pluck().get(key) as string | undefined;
	return value === undefined ? null : JSON.parse(value);
}
/** Which group this database is in, and as which device. Null: none. */
export const memberOf = (conn: Conn): { device: string; group: string } | null => metaOf(conn, 'self');
const setMeta = (conn: Conn, key: string, value: unknown) => void conn.sqlite.prepare('INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
export const configOf = (conn: Conn): SyncConfig | null => metaOf(conn, CONFIG);
export const saveConfig = (conn: Conn, config: SyncConfig) => setMeta(conn, CONFIG, config);

/**
 * Whether it has left its group for now. It still records what changes and when, so that it can come back to the same
 * group and nothing done meanwhile, here or there, is lost to what is older.
 */
export const hasLeft = (conn: Conn): boolean => metaOf(conn, LEFT) ?? false;
export const setLeft = (conn: Conn, left: boolean) => setMeta(conn, LEFT, left);

/** A file of the group holds one person's data, so there may be nobody else's here. */
export function isAlone(conn: Conn, accountId: string): boolean {
	const all = conn.db.select({ id: account.id }).from(account).all();
	return all.length === 1 && all[0].id === accountId;
}
export function checkAlone(conn: Conn, accountId: string) {
	if (!isAlone(conn, accountId)) throw new Error('Sync needs a database with one account.');
}

/** The engine's parts for this database. `schema`: its newest migration. `migrations`: the folder of this version's. */
export function partsOf(conn: Conn, group: string, { account: accountId, store: at }: SyncConfig, schema: number, migrations: string): EngineParts & Required<Pick<EngineParts, 'startOver'>> & { store: BlobStore } {
	const db = syncDb(conn.sqlite);
	const store = STORES[at.kind](at as never, group, secretsBeside(conn.sqlite.name).read);
	return {
		db,
		capture: createCapture(db, TABLES),
		tables: TABLES,
		store,
		log: createSyncLog({ store, codec: plainCodec, group }),
		accountId,
		schema,
		minReader: MIN_READER,
		clock: Date.now,
		derive: daysDeriver(accountId, () => userToday(accountId)),
		startOver: {
			before: () =>
				keepBeforeRestore().catch((e) => {
					throw new SyncError('no-copy', 0, e);
				}),
			put: (bytes) => putSnapshot(conn.sqlite, TABLES, accountId, bytes, (from) => upgradeSnapshot(from, migrations))
		}
	};
}

/**
 * Before an update of the tables: an old trigger may name a column that goes, and what a migration writes is nobody's
 * change, since every device runs it.
 */
export function pauseRecording(conn: Conn) {
	if (installed(conn)) createCapture(syncDb(conn.sqlite), TABLES).remove();
}

/** Of a database that has left its group: it records, and nothing goes out or comes in. */
const RESTING: Rounds = { state: () => ({ at: null, error: null, why: null, waiting: false, held: [] }), now: async () => {}, stop: async () => {} };

export interface Sync extends Rounds {
	/** The group's files as they are kept, for a server that passes them on. */
	files: Pick<Serving, 'store' | 'check'>;
	/** Puts all this database shares in the store, for a new device to start from. */
	snapshot(): Promise<void>;
	/** The server that keeps the files is too old to read what this version sends. It has it once it is updated. */
	unread(): boolean;
}

/**
 * Records and syncs from now on, until `stop`. Null for a database that is in no group. `schema` and `migrations` as
 * for `partsOf`. Nothing about the group's files can stop the app: what goes wrong there is in `state`.
 */
export function startSync(conn: Conn, schema: number, migrations: string, pace?: Pace): Sync | null {
	const self = memberOf(conn);
	// Joining was cut off, by a crash say, before anything changed.
	if (!self && installed(conn)) createCapture(syncDb(conn.sqlite), TABLES).uninstall();
	const config = configOf(conn);
	// The two are written together. Without the second, something else runs the engine here: the replay of the app's tests.
	if (!self || !config) return null;
	const parts = partsOf(conn, self.group, config, schema, migrations);
	const { db, capture, tables } = parts;
	capture.install();
	setMarks(marksOf(capture, config.account));
	const engine = createEngine(parts);
	const alone = <A extends unknown[], T>(run: (...a: A) => Promise<T>) => async (...a: A) => {
		checkAlone(conn, config.account);
		return run(...a);
	};
	const take = () => takeSnapshot(conn.sqlite, tables);
	const snapshot = alone(engine.putSnapshot);
	const tidy = config.keeps ? alone(() => engine.tidy(take)) : undefined;
	const waiting = () => db.all('SELECT 1 FROM sync_log UNION ALL SELECT 1 FROM sync_ready UNION ALL SELECT 1 FROM sync_outbox LIMIT 1').length > 0;
	const rounds = hasLeft(conn) ? RESTING : startRounds({ engine: { publish: alone(engine.publish), pull: alone(engine.pull), tidy }, waiting, pace });
	return {
		...rounds,
		files: { store: parts.store, check: parts.log.check },
		snapshot: () => snapshot(take),
		unread: () => (parts.store.reads?.() ?? Infinity) < parts.minReader,
		async stop() {
			await rounds.stop();
			setMarks(null);
		}
	};
}
