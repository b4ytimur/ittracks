// What a new device starts from: all of what the first one shares, and nothing of what it keeps to itself.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from '#lib/sync/capture.ts';
import { plainCodec } from '#lib/sync/codec.ts';
import { cut } from '#lib/sync/doc.ts';
import { begin, createEngine, join } from '#lib/sync/engine.ts';
import { formatHlc } from '#lib/sync/hlc.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { MANIFEST, MIN_READER } from '#lib/sync/manifest.ts';
import { memoryStore } from '#lib/sync/memory-store.ts';
import { TUNING } from '#lib/sync/types.ts';
import { rekeyOccurrences } from '../rekey';
import { putSnapshot, takeSnapshot, upgradeSnapshot } from './snapshot';
import { syncDb } from './sync-db';
import { TABLES } from './tables';

type Sqlite = Database.Database;
interface Column {
	name: string;
	type: string;
	pk: number;
}
const GROUP = 'c'.repeat(32);
const NOW = Date.UTC(2026, 11, 26, 12);
const store = () => memoryStore();
const open: Sqlite[] = [];
afterEach(() => open.splice(0).forEach((s) => s.close()));

/** An installed database with an account, and no more. */
function installed(account: string): Sqlite {
	const s = new Database(':memory:');
	open.push(s);
	s.pragma('foreign_keys = ON');
	const db = drizzle(s);
	migrate(db, { migrationsFolder: './drizzle' });
	db.transaction((tx) => rekeyOccurrences(tx as never));
	s.prepare('INSERT INTO account (id, username, password_hash, created_at) VALUES (?, ?, ?, 0)').run(account, account, `password of ${account}`);
	return s;
}
function parts(s: Sqlite, account: string, files: ReturnType<typeof memoryStore>, schema = 1) {
	const db = syncDb(s);
	// By the same clock as the engine's, or what is written is from its future.
	const capture = createCapture(db, TABLES, String(NOW));
	capture.install();
	return { db, capture, tables: TABLES, log: createSyncLog({ store: files, codec: plainCodec, group: GROUP }), accountId: account, schema, minReader: MIN_READER, clock: () => NOW };
}
const all = (s: Sqlite, sql: string) => s.prepare(sql).all() as Record<string, unknown>[];
const settingsOf = (s: Sqlite) => JSON.parse(s.prepare('SELECT data FROM settings').pluck().get() as string) as Record<string, unknown>;
/** The settings that travel. */
const shared = (s: Sqlite) => cut(TABLES.get('settings')!.doc!, settingsOf(s));

/** A row in every table that stays on a device, with a secret in each of its columns. */
function keepSecrets(s: Sqlite) {
	s.pragma('foreign_keys = OFF');
	for (const [table, spec] of Object.entries(MANIFEST)) {
		if (spec.sync !== 'local' || table === 'account') continue;
		const cols = s.pragma(`table_info("${table}")`) as Column[];
		s.prepare(`INSERT INTO "${table}" (${cols.map((c) => `"${c.name}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(cols.map((c) => (c.type === 'INTEGER' ? 7 : `secret in ${table}.${c.name}`)));
	}
	s.pragma('foreign_keys = ON');
}

let files: ReturnType<typeof memoryStore>;
let first: Sqlite;
let engine: ReturnType<typeof createEngine>;
/** A device in use: two habits, one of them in Undo and in what was sent, a logged day and settings. */
beforeEach(() => {
	files = store();
	first = installed('first');
	first.exec(`INSERT INTO habit (id, account_id, name, direction, start_date, created_at, settled_through) VALUES ('read', 'first', 'Read', 'build', '2026-01-01', 0, '2026-12-25');
		INSERT INTO occurrence (id, habit_id, date, status, rollup) VALUES ('day', 'read', '2026-12-25', 'missed', '{"done":0,"total":1}');
		INSERT INTO event (seq, account_id, at, type, v, source, data, uid, token_id) VALUES (41, 'first', 1, 'log.done', 1, 'app', '{}', 'e', 'secret key id');
		INSERT INTO private_lock (account_id, passcode_hash, recovery_hash, wrong_tries, wait_until, created_at) VALUES ('first', 'p', 'r', 4, 5, 0);
		INSERT INTO settings (account_id, data) VALUES ('first', '{"scheme":"dark","timeZone":"secret/zone","dayNote":true,"stats":{"last":"secret board"}}')`);
	keepSecrets(first);
	const p = parts(first, 'first', files);
	engine = createEngine(p);
	begin(p.db, TABLES, { device: 'a'.repeat(32), group: GROUP, schema: p.schema });
});
const snapshot = () => engine.putSnapshot(() => takeSnapshot(first, TABLES));
const start = (s: Sqlite, p: Parameters<typeof join>[0], account: string, upgrade: (from: Sqlite) => void = () => {}) => join(p, { device: 'b'.repeat(32), group: GROUP }, (bytes) => putSnapshot(s, TABLES, account, bytes, upgrade));

describe('a snapshot', () => {
	it('holds nothing that stays on the device', () => {
		const bytes = takeSnapshot(first, TABLES);
		expect(Buffer.from(first.serialize()).includes('secret in')).toBe(true);
		expect(Buffer.from(bytes).includes('secret')).toBe(false);
		expect(Buffer.from(bytes).includes('password of')).toBe(false);
		const s = new Database(Buffer.from(bytes));
		open.push(s);
		for (const [table, spec] of Object.entries(MANIFEST)) if (spec.sync === 'local') expect(all(s, `SELECT * FROM "${table}"`), table).toEqual([]);
		expect(all(s, 'SELECT wrong_tries, wait_until FROM private_lock')).toEqual([{ wrong_tries: 0, wait_until: null }]);
	});
	it('goes out once everything in it has', async () => {
		first.exec("UPDATE habit SET name = 'Read more'");
		await snapshot();
		expect((await files.list('changes/')).length).toBe(1);
		expect((await files.list('snapshots/')).length).toBe(2);
	});
	it('waits for what someone changes while the last of it goes out', async () => {
		const { put } = files;
		files.put = async (...file) => {
			files.put = put;
			await put(...file);
			first.exec("UPDATE habit SET name = 'Read even more'");
		};
		first.exec("UPDATE habit SET name = 'Read more'");
		await engine.putSnapshot(() => {
			expect(all(first, 'SELECT * FROM sync_ready')).toEqual([]);
			return takeSnapshot(first, TABLES);
		});
		expect((await files.list('changes/')).length).toBe(2);
	});
});

describe('a new device', () => {
	let second: Sqlite;
	let p: ReturnType<typeof parts>;
	beforeEach(() => {
		second = installed('second');
		second.exec(`INSERT INTO habit (id, account_id, name, direction, start_date, created_at) VALUES ('own', 'second', 'Its own', 'build', '2026-01-01', 0);
			INSERT INTO settings (account_id, data) VALUES ('second', '{"scheme":"light","weightUnit":"lb","timeZone":"Europe/Berlin"}')`);
		keepSecrets(second);
		p = parts(second, 'second', files);
	});
	const names = () => all(second, 'SELECT name FROM habit ORDER BY id').map((h) => h.name);

	it('shows what the first one does, also what the app had worked out, under its own account', async () => {
		await snapshot();
		expect(await start(second, p, 'second')).toBe('joined');
		expect(all(second, 'SELECT id, account_id, name, settled_through FROM habit')).toEqual([{ id: 'read', account_id: 'second', name: 'Read', settled_through: '2026-12-25' }]);
		expect(all(second, 'SELECT * FROM occurrence')).toEqual(all(first, 'SELECT * FROM occurrence'));
		expect(all(second, 'SELECT seq, uid, account_id, token_id FROM event')).toEqual([{ seq: 41, uid: 'e', account_id: 'second', token_id: null }]);
		expect(shared(second)).toEqual(shared(first));
		expect(settingsOf(second)).toMatchObject({ scheme: 'dark', weightUnit: 'kg', timeZone: 'Europe/Berlin' });
	});
	it('keeps its password, keys and sign-ins, and drops what was about the data it had', async () => {
		await snapshot();
		await start(second, p, 'second');
		expect(all(second, 'SELECT id, password_hash FROM account')).toEqual([{ id: 'second', password_hash: 'password of second' }]);
		const left = Object.entries(MANIFEST).flatMap(([t, spec]) => (spec.sync === 'local' && all(second, `SELECT * FROM "${t}"`).length ? [t] : []));
		expect(left.sort()).toEqual(['account', 'api_token', 'app_value', 'auth_session', 'device_key', 'focus_clock', 'op_applied', 'push_subscription']);
	});
	it('goes on from there: what either does next reaches the other', async () => {
		await snapshot();
		await start(second, p, 'second');
		const other = createEngine(p);
		first.exec("INSERT INTO habit (id, account_id, name, direction, start_date, created_at) VALUES ('run', 'first', 'Run', 'build', '2026-01-01', 0)");
		second.exec("UPDATE habit SET name = 'Read a page'");
		await engine.publish();
		expect(await other.publish()).toBe(1);
		await other.pull();
		await engine.pull();
		for (const s of [first, second]) expect(all(s, 'SELECT name FROM habit ORDER BY id').map((h) => h.name)).toEqual(['Read a page', 'Run']);
	});
	it('can start over, with nothing left to send from before', async () => {
		await snapshot();
		await start(second, p, 'second');
		second.exec("UPDATE habit SET name = 'not sent'");
		const { put } = files;
		files.put = () => Promise.reject(new Error('offline'));
		await expect(createEngine(p).publish()).rejects.toThrow('offline');
		files.put = put;
		expect(await start(second, p, 'second')).toBe('joined');
		expect(names()).toEqual(['Read']);
		await createEngine(p).publish();
		expect(await files.list('changes/')).toEqual([]);
	});
	it('stays as it was where there is no snapshot, or one it can not read yet', async () => {
		expect(await start(second, p, 'second')).toBe('none');
		await snapshot();
		const [part] = (await files.list('snapshots/')).filter((n) => n.endsWith('.snp'));
		const bytes = (await files.get(part)) as Uint8Array;
		await files.remove(part);
		expect(await start(second, p, 'second')).toBe('unavailable');
		await files.put(part, bytes);
		expect(await start(second, { ...p, schema: 0 }, 'second')).toBe('newer');
		expect(names()).toEqual(['Its own']);
	});
	it('stays as it was when it fails halfway', async () => {
		await snapshot();
		await expect(
			start(second, p, 'second', () => {
				throw new Error('the disk is full');
			})
		).rejects.toThrow('the disk is full');
		expect(names()).toEqual(['Its own']);
		expect(all(second, 'SELECT capture FROM sync_ctl')).toEqual([{ capture: 0 }]);
	});
	it('does not start from a clock far ahead of its own', async () => {
		const at = NOW + TUNING.maxFutureMs;
		const keep = (ms: number) => p.log.putSnapshot({ device: 'a'.repeat(32), seq: 0 }, { schema: 1, hlcTo: formatHlc({ ms, ctr: 0 }, 'a'.repeat(32)), bytes: takeSnapshot(first, TABLES), files: [] });
		await keep(at + 1);
		expect(await start(second, p, 'second')).toBe('future');
		expect(names()).toEqual(['Its own']);
		files = store();
		p = parts(second, 'second', files);
		await keep(at);
		expect(await start(second, p, 'second')).toBe('joined');
	});
	it('brings a snapshot from an older version up to date', async () => {
		const dir = mkdtempSync(path(tmpdir(), 'ittracks-migrations-'));
		try {
			cpSync('./drizzle', dir, { recursive: true });
			const journal = path(dir, 'meta', '_journal.json');
			const j = JSON.parse(readFileSync(journal, 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
			const last = j.entries.at(-1)!;
			j.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag: '9999_later' });
			writeFileSync(journal, JSON.stringify(j));
			writeFileSync(path(dir, '9999_later.sql'), "UPDATE habit SET name = name || ' (updated)';");
			await snapshot();
			expect(await start(second, { ...p, schema: 2 }, 'second', (from) => upgradeSnapshot(from, dir))).toBe('joined');
			expect(names()).toEqual(['Read (updated)']);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
