// Boot, step by step, on real files: what it refuses, the copy it keeps before an update, and the
// desktop's seeded sign-in.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOCAL_SESSION_MS } from '#lib/host/protocol.ts';
import { BootError, startServer, type Booted } from './boot';
import { olderEventId } from './core/export';
import { loadServerConfig, type ServerConfig } from './config-schema';
import { setConfigForTests } from './config';
import { setConnection } from './db';
import { prunePreUpdate, readJournal } from './db/migrations';
import { readSession } from './auth';

const journal = readJournal('./drizzle');
const last = journal.at(-1)!;
let dir: string;
let running: Booted | null = null;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'ittracks-boot-'));
	return () => rmSync(dir, { recursive: true, force: true });
});
afterEach(async () => {
	await running?.stop();
	running = null;
	setConnection(null);
	setConfigForTests(null);
});

function serverConfig(over: Partial<ServerConfig> = {}): ServerConfig {
	const c = { ...loadServerConfig({ DATABASE_PATH: join(dir, 'ittracks.db') }), ...over };
	setConfigForTests(c);
	return c;
}
async function boot(c: ServerConfig, now?: Date) {
	running = await startServer(c, now);
	return running;
}
async function stop() {
	await running?.stop();
	running = null;
	setConnection(null);
}
const rows = (file: string, sql: string) => {
	const d = new Database(file, { readonly: true });
	try {
		return d.prepare(sql).all();
	} finally {
		d.close();
	}
};
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
async function refused(c: ServerConfig) {
	try {
		await startServer(c);
	} catch (e) {
		setConnection(null);
		return e as BootError;
	}
	throw new Error('boot was not refused');
}

describe('a new database', () => {
	it('gets every migration and no pre-update copy', async () => {
		const c = serverConfig();
		expect((await boot(c)).schema).toBe(last.idx);
		await stop();
		expect(rows(c.dbPath, 'select count(*) as n from __drizzle_migrations')).toEqual([{ n: journal.length }]);
		expect(existsSync(join(c.backupsDir, 'pre-update'))).toBe(false);
	});
	it('closes cleanly: the WAL is folded back and emptied', async () => {
		const c = serverConfig();
		await boot(c);
		await stop();
		const wal = `${c.dbPath}-wal`;
		expect(!existsSync(wal) || readFileSync(wal).length === 0).toBe(true);
	});
});

describe('an update', () => {
	it('keeps a copy before migrating, and names it in last.json', async () => {
		const c = serverConfig();
		databaseAt(last.idx - 1, c.dbPath);
		await boot(c, new Date('2026-12-03T10:00:00Z'));
		await stop();
		const pre = join(c.backupsDir, 'pre-update');
		const name = `ittracks-s${String(last.idx - 1).padStart(4, '0')}-to-s${String(last.idx).padStart(4, '0')}-2026-12-03T10-00-00Z.db`;
		expect(readdirSync(pre).sort()).toEqual([name, 'last.json']);
		expect(JSON.parse(readFileSync(join(pre, 'last.json'), 'utf8'))).toEqual({ lastPreUpdate: { file: name, from: last.idx - 1, to: last.idx } });
		// The copy is the database as it was: one migration behind.
		expect(rows(join(pre, name), 'select count(*) as n from __drizzle_migrations')).toEqual([{ n: journal.length - 1 }]);
		expect(rows(c.dbPath, 'select count(*) as n from __drizzle_migrations')).toEqual([{ n: journal.length }]);
	});
	it('stops before migrating when the copy can\'t be made', async () => {
		const c = serverConfig({ backupsDir: join(dir, 'not-a-folder') });
		databaseAt(last.idx - 1, c.dbPath);
		writeFileSync(join(dir, 'not-a-folder'), 'x');
		const e = await refused(c);
		expect(e).toMatchObject({ stage: 'migrate', code: 'snapshot' });
		expect(rows(c.dbPath, 'select count(*) as n from __drizzle_migrations')).toEqual([{ n: journal.length - 1 }]);
	});
	it('keeps the three newest copies, and never the one last.json names', () => {
		const files = ['ittracks-s0020-to-s0021-2026-01-01T00-00-00Z.db', 'ittracks-s0021-to-s0022-2026-02-01T00-00-00Z.db', 'ittracks-s0022-to-s0023-2026-03-01T00-00-00Z.db', 'ittracks-s0023-to-s0024-2026-04-01T00-00-00Z.db', 'last.json', 'other.db'];
		expect(prunePreUpdate(files, 3, files[3])).toEqual([files[0]]);
		expect(prunePreUpdate(files, 3, files[0])).toEqual([]);
	});
});

describe('a database this build must not open', () => {
	it('from a newer ittracks: refused, and left exactly as it was', async () => {
		const c = serverConfig();
		await boot(c);
		await stop();
		const d = new Database(c.dbPath);
		d.prepare('insert into __drizzle_migrations (hash, created_at) values (?, ?)').run('future', last.when + 86_400_000);
		d.close();
		const before = sha(c.dbPath);
		const e = await refused(c);
		expect(e).toBeInstanceOf(BootError);
		expect(e).toMatchObject({ stage: 'open', code: 'newer-data', detail: { dataVersion: journal.length, knows: last.idx } });
		expect(sha(c.dbPath)).toBe(before);
	});
	it('updated by a migration that differs from the bundled one: refused before migrating', async () => {
		const c = serverConfig();
		await boot(c);
		await stop();
		const d = new Database(c.dbPath);
		d.prepare('update __drizzle_migrations set hash = ? where created_at = ?').run('edited', journal[3].when);
		d.close();
		expect(await refused(c)).toMatchObject({ stage: 'migrate', code: 'edited-migration' });
	});
	it('a damaged file: refused at open', async () => {
		const c = serverConfig();
		writeFileSync(c.dbPath, 'this is not a database, just text long enough to be read as a page header…'.repeat(20));
		expect(await refused({ ...c, checkIntegrity: true })).toMatchObject({ stage: 'open', code: 'damaged' });
	});
});

describe('the desktop\'s sign-in', () => {
	const token = 'launch-token';
	const sessionHash = createHash('sha256').update(token).digest('hex');
	const desktopConfig = () => {
		const c = serverConfig();
		return {
			...c,
			preset: 'desktop',
			auth: { mode: 'local', sessionHash },
			origin: 'http://127.0.0.1:28711',
			allowedHosts: ['127.0.0.1:28711']
		} as ServerConfig;
	};
	it('makes the one account, with no password, and seeds this launch\'s session', async () => {
		const at = new Date('2026-12-03T10:00:00Z');
		await boot(desktopConfig(), at);
		expect(rows(join(dir, 'ittracks.db'), "select username, password_hash as hash from account")).toEqual([{ username: 'local', hash: '!local' }]);
		const s = rows(join(dir, 'ittracks.db'), 'select id, expires_at as at from auth_session') as { id: string; at: number }[];
		expect(s).toEqual([{ id: sessionHash, at: Math.floor((at.getTime() + LOCAL_SESSION_MS) / 1000) }]);
		expect(readSession(token)).toMatchObject({ username: 'local' });
	});
	it('refuses an earlier launch\'s session', async () => {
		await boot(desktopConfig());
		await stop();
		const d = new Database(join(dir, 'ittracks.db'));
		const id = (d.prepare('select id from account').get() as { id: string }).id;
		d.prepare('insert into auth_session (id, account_id, expires_at) values (?, ?, ?)').run('old', id, Math.floor(Date.now() / 1000) + 3600);
		d.close();
		await boot(desktopConfig());
		expect(rows(join(dir, 'ittracks.db'), 'select id from auth_session')).toEqual([{ id: sessionHash }]);
	});
	it('keeps an account that is already there', async () => {
		const c = serverConfig();
		await boot(c);
		await stop();
		const d = new Database(c.dbPath);
		d.prepare("insert into account (id, username, password_hash, created_at) values ('a1', 'me', '$argon2id$x', 0)").run();
		d.close();
		await boot(desktopConfig());
		expect(rows(c.dbPath, 'select id, username from account')).toEqual([{ id: 'a1', username: 'me' }]);
	});
});

/** The bundled migrations up to and including `idx`: a build from that version. */
function migrationsUpTo(idx: number) {
	const to = join(dir, `drizzle-${idx}`);
	cpSync('./drizzle', to, { recursive: true });
	const j = JSON.parse(readFileSync(join(to, 'meta', '_journal.json'), 'utf8'));
	j.entries = j.entries.filter((e: { idx: number }) => e.idx <= idx);
	writeFileSync(join(to, 'meta', '_journal.json'), JSON.stringify(j));
	return to;
}
/** A database file as that version left it, with nothing in it but its tables. */
function databaseAt(idx: number, file: string) {
	const d = new Database(file);
	try {
		migrate(drizzle(d), { migrationsFolder: migrationsUpTo(idx) });
	} finally {
		d.close();
	}
}

describe('one row per habit per day (the rekey)', () => {
	const DAY = '2026-11-30';
	/** The version before the rekey, with two rows for one habit's day, as a sync or an import could leave. */
	function twoRowsForOneDay(file: string) {
		databaseAt(last.idx - 1, file);
		const d = new Database(file);
		const at = Date.parse('2026-11-30T20:00:00Z');
		d.exec(`
			insert into account (id, username, password_hash, created_at) values ('a1', 'me', 'x', ${at});
			insert into task (id, account_id, name, created_at) values ('t1', 'a1', 'Read', ${at});
			insert into habit (id, account_id, name, direction, start_date, created_at) values ('h1', 'a1', 'Read', 'build', '2026-11-01', ${at});
			insert into occurrence (id, habit_id, date, status, notes, finished_at) values ('done-row', 'h1', '${DAY}', 'done', 'finished', ${at / 1000});
			insert into occurrence (id, habit_id, date, status, notes) values ('open-row', 'h1', '${DAY}', 'due', 'started on the phone');
			insert into entry (id, occurrence_id, task_id, "values", sort_order, path) values ('e1', 'done-row', 't1', '{"m":20}', 0, 's1');
			insert into entry (id, occurrence_id, task_id, "values", sort_order, path) values ('e2', 'open-row', 't1', '{"m":5}', 0, 's1');
			insert into entry (id, occurrence_id, task_id, "values", sort_order, path) values ('e3', 'open-row', 't1', '{"m":3}', 1, 's1#2');
			insert into event (account_id, at, type, habit_id, date, source, data) values ('a1', ${at}, 'occurrence.done', 'h1', '${DAY}', 'app', '{"occurrenceId":"open-row"}');
		`);
		d.close();
	}
	const DAYS = ['select * from occurrence order by id', 'select * from entry order by id', 'select * from rekey_merged order by old_id', 'select * from occurrence_alias order by old_id', 'select data from event order by seq'];
	const dump = (file: string) => DAYS.map((q) => rows(file, q));

	it('updates and boots from every earlier version of the data', async () => {
		for (const e of journal.slice(0, -1)) {
			const c = serverConfig({ dbPath: join(dir, `v${e.idx}.db`) });
			databaseAt(e.idx, c.dbPath);
			await boot(c);
			await stop();
			expect(rows(c.dbPath, 'select count(*) as n from __drizzle_migrations'), `from ${e.tag}`).toEqual([{ n: journal.length }]);
			expect(rows(c.dbPath, "select name from sqlite_master where name = 'occurrence_habit_date'"), `from ${e.tag}`).toHaveLength(1);
		}
	}, 120_000);

	it('boots two rows for one day to one row that keeps the done fact; the other is kept in rekey_merged', async () => {
		const c = serverConfig();
		twoRowsForOneDay(c.dbPath);
		await boot(c, new Date('2026-12-05T10:00:00Z'));
		await stop();
		const [days, entries, merged, alias, events] = dump(c.dbPath) as Record<string, unknown>[][];
		expect(days).toHaveLength(1);
		const id = days[0].id as string;
		expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(days[0]).toMatchObject({ habit_id: 'h1', date: DAY, status: 'done', notes: 'finished\n\nstarted on the phone' });
		expect(entries.map((e) => [e.id, e.occurrence_id, e.path])).toEqual([
			['e1', id, 's1'],
			['e3', id, 's1#2']
		]);
		expect(merged).toEqual([expect.objectContaining({ old_id: 'open-row', new_id: id, habit_id: 'h1', date: DAY })]);
		expect(JSON.parse(merged[0].entries as string).map((e: { id: string }) => e.id)).toEqual(['e2']);
		expect(alias).toEqual([
			{ old_id: 'done-row', new_id: id },
			{ old_id: 'open-row', new_id: id }
		]);
		expect(events).toEqual([{ data: JSON.stringify({ occurrenceId: id }) }]);
	});

	it('changes nothing on a second boot, and gives the same rows on a copy of the same file', async () => {
		const c = serverConfig();
		twoRowsForOneDay(c.dbPath);
		const copy = join(dir, 'copy.db');
		cpSync(c.dbPath, copy);
		const now = new Date('2026-12-05T10:00:00Z');
		await boot(c, now);
		await stop();
		const once = dump(c.dbPath);
		await boot(c, new Date('2026-12-06T10:00:00Z'));
		await stop();
		expect(dump(c.dbPath)).toEqual(once);
		await boot(serverConfig({ dbPath: copy, backupsDir: join(dir, 'copy-backups') }), now);
		await stop();
		expect(dump(copy)).toEqual(once);
	});
});

it('an update counts a habit that is in the archive as there since its last day', async () => {
	const c = serverConfig();
	databaseAt(journal.findIndex((e) => e.tag.endsWith('habit_away')) - 1, c.dbPath);
	const d = new Database(c.dbPath);
	d.exec(`
		insert into account (id, username, password_hash, created_at) values ('a1', 'me', 'x', 0);
		insert into habit (id, account_id, name, direction, start_date, created_at, archived, settled_through) values
			('old', 'a1', 'Read', 'build', '2026-11-01', 0, 1, '2026-11-30'), ('here', 'a1', 'Walk', 'build', '2026-11-01', 0, 0, '2026-11-30'),
			('group', 'a1', 'Morning', 'build', '2026-11-01', 0, 1, null), ('empty', 'a1', 'Evening', 'build', '2026-11-01', 0, 1, null);
		insert into occurrence (id, habit_id, date, status) values ('o1', 'group', '2026-11-19', 'done'), ('o2', 'group', '2026-11-20', 'missed');
	`);
	d.close();
	await boot(c);
	await stop();
	expect(rows(c.dbPath, 'select id, away from habit order by id')).toEqual([
		{ id: 'empty', away: null },
		{ id: 'group', away: '[{"from":"2026-11-21","until":null}]' },
		{ id: 'here', away: null },
		{ id: 'old', away: '[{"from":"2026-12-01","until":null}]' }
	]);
});

it('an update gives every event the id that an import of an older backup gives it', async () => {
	const c = serverConfig();
	databaseAt(journal.findIndex((e) => e.tag.endsWith('event_uid')) - 1, c.dbPath);
	const at = Date.parse('2026-11-30T20:00:00.123Z');
	const d = new Database(c.dbPath);
	d.exec(`
		insert into account (id, username, password_hash, created_at) values ('a1', 'me', 'x', 0);
		insert into event (seq, account_id, at, type, source, data) values (4, 'a1', ${at}, 'note.saved', 'app', '{}'), (7, 'a1', ${at}, 'note.saved', 'app', '{}');
	`);
	d.close();
	await boot(c);
	await stop();
	expect(rows(c.dbPath, 'select uid, hlc from event order by seq')).toEqual([4, 7].map((seq) => ({ uid: olderEventId({ at: new Date(at).toISOString(), seq }), hlc: null })));
});

it('old logs that say Target and reach only the Minimum are corrected once, after a copy of the database is kept', async () => {
	const c = serverConfig();
	await boot(c);
	await stop();
	const d = new Database(c.dbPath);
	d.exec(`
		delete from app_value where key = 'old-levels';
		insert into account (id, username, password_hash, created_at) values ('a1', 'me', 'x', 0);
		insert into task (id, account_id, name, created_at) values ('t1', 'a1', 'Read', 0);
		insert into metric (id, task_id, name, type, sort_order) values ('m1', 't1', 'Pages', 'number', 0);
		insert into habit (id, account_id, name, direction, start_date, levels, minimum_counts, created_at) values ('h1', 'a1', 'Reading', 'build', '2026-12-01', '{"enabled":true,"minimum":"","target":"","stretch":""}', 1, 0);
		insert into variant (id, habit_id, name, sort_order) values ('v1', 'h1', 'Main', 0);
		insert into slot (id, variant_id, task_id, sort_order, targets, min_targets) values ('s1', 'v1', 't1', 0, '{"m1":20}', '{"m1":5}');
		insert into occurrence (id, habit_id, date, variant_id, status) values ('o1', 'h1', '2026-12-01', 'v1', 'done'), ('o2', 'h1', '2026-12-02', 'v1', 'done');
		insert into entry (id, occurrence_id, task_id, sort_order, "values") values ('e1', 'o1', 't1', 0, '{"m1":8,"_summary":true}'), ('e2', 'o2', 't1', 0, '{"m1":20,"_summary":true}');
	`);
	d.close();
	const levels = (file: string) => rows(file, 'select date, level from occurrence order by date');
	await boot(c, new Date('2026-12-27T10:00:00Z'));
	await stop();
	expect(levels(c.dbPath)).toEqual([{ date: '2026-12-01', level: 'minimum' }, { date: '2026-12-02', level: null }]);
	const copies = () => readdirSync(c.backupsDir).filter((f) => /^ittracks-before-fix-.*\.db$/.test(f));
	expect(copies()).toEqual(['ittracks-before-fix-2026-12-27T10-00-00Z.db']);
	expect(levels(join(c.backupsDir, copies()[0]))).toEqual([{ date: '2026-12-01', level: null }, { date: '2026-12-02', level: null }]);
	await boot(c, new Date('2026-12-28T10:00:00Z'));
	await stop();
	expect(copies()).toHaveLength(1);
});
