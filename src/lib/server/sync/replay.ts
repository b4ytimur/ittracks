// Every test of the app, a second time, with recording on and a second database that follows. After each
// test the two must hold the same, so a save written in a way sync can't follow fails here, whatever
// table it is in and whoever wrote it. Run by `npm run test:sync`; vite.config.ts loads it.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { afterEach, expect, vi } from 'vitest';
import { canon } from '#lib/sync/canon.ts';
import { createCapture } from '#lib/sync/capture.ts';
import { plainCodec } from '#lib/sync/codec.ts';
import { begin, createEngine, type Engine } from '#lib/sync/engine.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { MANIFEST } from '#lib/sync/manifest.ts';
import { memoryStore } from '#lib/sync/memory-store.ts';
import { createRows } from '#lib/sync/rows.ts';
import { tablesOf } from '#lib/sync/tables.ts';
import { syncDb } from './sync-db';

type Sqlite = Database.Database;
interface Pair {
	from: Sqlite;
	/** Made once there is an account to follow. */
	to?: Sqlite;
	engines?: Engine[];
}

const GROUP = 'c'.repeat(32);
const TABLES = tablesOf(MANIFEST);
/** Tests turn the clock; the engine's stays far ahead of any of them. */
const realNow = Date.now;
const LATE = 4000 * 86_400_000;
const files = memoryStore();
let pair: Pair | null = null;
let migrateReal: (db: unknown, o: { migrationsFolder: string }) => void;

const hasTable = (s: Sqlite, name: string) => !!s.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
/** Every migration ran: a test of the migrations themselves stops halfway. */
const isWhole = (s: Sqlite) => Object.keys(MANIFEST).every((t) => hasTable(s, t));

function record(s: Sqlite, device: string) {
	const db = syncDb(s);
	createCapture(db, TABLES).install();
	begin(db, { device: device.repeat(32), group: GROUP });
}
function engineOf(s: Sqlite, device: string, accountId: string): Engine {
	const db = syncDb(s);
	const log = createSyncLog({ store: files, codec: plainCodec, group: GROUP, device: device.repeat(32) });
	return createEngine({ db, capture: createCapture(db, TABLES), tables: TABLES, log, accountId, schema: 1, clock: () => realNow() + LATE });
}

vi.mock('drizzle-orm/better-sqlite3/migrator', async (original) => {
	const real = await original<{ migrate: typeof migrateReal }>();
	migrateReal = real.migrate;
	return {
		...real,
		migrate(db: { $client: Sqlite }, o: { migrationsFolder: string }) {
			real.migrate(db, o);
			// The first whole database of a test file is the app's.
			if (pair || !isWhole(db.$client)) return;
			pair = { from: db.$client };
			record(pair.from, 'a');
		}
	};
});

/** Every register by row. A day that was only worked out isn't sent, so it doesn't count. */
function registers(s: Sqlite, accountId: string): Record<string, string> {
	const db = syncDb(s);
	const rows = createRows(db, TABLES, accountId, () => '');
	const out: Record<string, string> = {};
	for (const t of TABLES.values())
		for (const k of db.all(`SELECT ${t.spec.key.join(', ') || '1'} FROM "${t.name}"`)) {
			const r = rows.get(t, t.spec.key.map((c) => k[c]));
			const values = rows.values(r);
			if (t.spec.existence !== 'derived' || [...t.facts].some((c) => (values[c] ?? null) !== null)) out[r.ref] = canon(values);
		}
	return out;
}

afterEach(async () => {
	if (!pair?.from.open) return;
	const accounts = pair.from.prepare('SELECT * FROM account').all() as Record<string, unknown>[];
	// A database in a group is one person's.
	if (accounts.length > 1) pair.from.exec('UPDATE sync_ctl SET capture = 0');
	if (accounts.length !== 1) return;
	const id = accounts[0].id as string;
	if (!pair.engines) {
		const to = (pair.to = new Database(':memory:'));
		to.pragma('foreign_keys = ON');
		migrateReal(drizzle(to), { migrationsFolder: './drizzle' });
		to.prepare(`INSERT INTO account (${Object.keys(accounts[0]).join(', ')}) VALUES (${Object.keys(accounts[0]).map(() => '?').join(', ')})`).run(...Object.values(accounts[0]));
		record(to, 'b');
		pair.engines = [engineOf(pair.from, 'a', id), engineOf(to, 'b', id)];
	}
	const [from, to] = pair.engines;
	await from.publish();
	expect((await to.pull()).held).toEqual([]);
	expect(registers(pair.to!, id)).toEqual(registers(pair.from, id));
	expect(await to.publish()).toBe(0);
});
