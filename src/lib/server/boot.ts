// Starting the server, in order: open the database, check it, keep a copy before an update changes
// it, migrate, repair, seed the desktop's sign-in, start sync where it is on, start the jobs, tell the desktop shell it is
// ready, and stop them all cleanly at quit. Each step that can fail throws a BootError naming its
// stage, which the desktop shell turns into a dialog a person can act on (Docker logs it and stops).
import { mkdirSync, renameSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { hostPort, type FatalStage } from '#lib/host/protocol.ts';
import type { ServerConfig } from './config-schema';
import { connection, openDb, setConnection, type Conn } from './db';
import { appValue } from './db/schema';
import { migrationState, preUpdateName, prunePreUpdate, readJournal, type JournalEntry } from './db/migrations';
import { upgradeRows } from './db/upgrade';
import { seedLocalSession } from './auth';
import { restorePartialDays } from './today';
import { correctOldLevels } from './old-levels';
import { keepCopy } from './backups';
import { startJobs } from './jobs';
import { tellShell } from './shell-prefs';
import { rekeyOccurrences } from './rekey';
import { readCopy } from './sync/copy';
import { createHub, type Hub } from './sync/hub';
import { createMember, type Member } from './sync/member';
import { pauseRecording, startSync, type Sync } from './sync/service';

export class BootError extends Error {
	constructor(
		readonly stage: FatalStage,
		readonly code: string,
		message: string,
		readonly detail: Record<string, unknown> = {}
	) {
		super(message);
		this.name = 'BootError';
	}
}

/** How many pre-update copies are kept. */
const KEEP_PRE_UPDATE = 3;

const errCode = (e: unknown) => String((e as { code?: string })?.code ?? '');
const isFull = (e: unknown) => ['ENOSPC', 'SQLITE_FULL'].includes(errCode(e));

/** Opens the database file, and checks it when the config asks (the first boot after a restore). */
function open(cfg: ServerConfig): Conn {
	let conn: Conn;
	try {
		conn = openDb(cfg.dbPath);
	} catch (e) {
		const code = errCode(e);
		if (isFull(e)) throw new BootError('open', 'disk-full', 'The disk is full.');
		if (['SQLITE_READONLY', 'EACCES', 'EPERM', 'EROFS', 'SQLITE_CANTOPEN'].includes(code)) throw new BootError('open', 'read-only', `The database can't be opened for writing (${code}).`);
		if (['SQLITE_NOTADB', 'SQLITE_CORRUPT'].includes(code)) throw new BootError('open', 'damaged', `The database file is damaged (${code}).`);
		throw new BootError('open', code || 'error', String((e as Error)?.message ?? e));
	}
	if (cfg.checkIntegrity) {
		let result: unknown;
		try {
			result = conn.sqlite.pragma('integrity_check', { simple: true });
		} catch (e) {
			result = errCode(e) || String(e);
		}
		if (result !== 'ok') {
			conn.sqlite.close();
			throw new BootError('open', 'damaged', `The database file is damaged: ${String(result)}`);
		}
	}
	return conn;
}

/** The copy taken before pending migrations run, and the record naming it. Any failure stops the boot. */
async function keepPreUpdate(conn: Conn, cfg: ServerConfig, from: number, to: number, now: Date) {
	const dir = join(cfg.backupsDir, 'pre-update');
	const file = preUpdateName(from, to, now);
	const part = join(dir, `${file}.partial`);
	try {
		mkdirSync(dir, { recursive: true });
		await conn.sqlite.backup(part);
		renameSync(part, join(dir, file));
		const record = join(dir, 'last.json');
		writeFileSync(`${record}.partial`, JSON.stringify({ lastPreUpdate: { file, from, to } }, null, 2));
		renameSync(`${record}.partial`, record);
	} catch (e) {
		try {
			rmSync(part, { force: true });
		} catch {
			// Nothing to tidy.
		}
		throw new BootError('migrate', isFull(e) ? 'no-space' : 'snapshot', `The copy before updating your data could not be made: ${String((e as Error)?.message ?? e)}`);
	}
	try {
		for (const old of prunePreUpdate(readdirSync(dir), KEEP_PRE_UPDATE, file)) rmSync(join(dir, old), { force: true });
	} catch (e) {
		console.warn('Pruning pre-update copies failed', e);
	}
}

/** Refuses a database this build can't safely open, then keeps a copy and migrates. Returns the schema index. */
async function upToDate(conn: Conn, cfg: ServerConfig, now: Date): Promise<number> {
	let journal: JournalEntry[];
	try {
		journal = readJournal(cfg.migrationsDir);
	} catch (e) {
		throw new BootError('boot', 'no-migrations', `The bundled migrations can't be read from ${cfg.migrationsDir}: ${String((e as Error)?.message ?? e)}`);
	}
	const state = migrationState(conn.sqlite, journal);
	if (state.newer)
		throw new BootError('open', 'newer-data', `This data was saved by a newer version of ittracks (data version ${state.applied - 1}). This version understands data up to version ${state.to}.`, {
			dataVersion: state.applied - 1,
			knows: state.to
		});
	if (state.edited !== null) throw new BootError('migrate', 'edited-migration', `The data was updated by a migration this version doesn't have (recorded at ${state.edited}).`);
	if (state.pending.length && state.applied > 0) await keepPreUpdate(conn, cfg, state.from, state.to, now);
	try {
		pauseRecording(conn);
		migrate(conn.db, { migrationsFolder: cfg.migrationsDir });
	} catch (e) {
		if (isFull(e)) throw new BootError('migrate', 'no-space', 'The disk filled up while updating your data. Nothing was changed.');
		throw new BootError('migrate', 'failed', `Updating the data failed: ${String((e as Error)?.message ?? e)}`);
	}
	return state.to;
}

/** A repair of rows older code wrote, run once per database; the count it changed is kept. */
function once(key: string, run: () => number) {
	const { db } = connection();
	db.transaction((tx) => {
		if (tx.select().from(appValue).where(eq(appValue.key, key)).get()) return;
		const n = run();
		tx.insert(appValue).values({ key, value: String(n) }).run();
	});
}

function repair(now: Date) {
	const { db } = connection();
	// Every day under the id worked out from its habit and date, one row per day.
	const r = db.transaction((tx) => rekeyOccurrences(tx, now));
	if (r.days) console.log(`Days given their ids: ${r.days}${r.merged ? `, with ${r.merged} second row${r.merged === 1 ? '' : 's'} merged (kept in rekey_merged)` : ''}.`);
	// Rows still in a shape older code wrote (choice options as words): brought up to date.
	db.transaction((tx) => upgradeRows(tx));
	// Days that got part of the way and were settled as missed before the partial-day rule.
	once('partial-days-restored', restorePartialDays);
	// Again for days logged part of the way through a key or a quick-log link, before those were
	// judged by the same rule as the app.
	once('partial-days-restored-2', restorePartialDays);
}

/** Old logs whose level says more than they hold, put right once, with a copy kept first. Without room for one it waits for a later start. */
async function correctLevels(cfg: ServerConfig, now: Date) {
	try {
		const n = await correctOldLevels(() => keepCopy('before-fix', now, cfg.backupsDir));
		if (n) console.log(`Old logs whose level was corrected from Target to Minimum: ${n}. A copy from before is in ${cfg.backupsDir}.`);
	} catch (e) {
		console.warn('The level of old logs was not corrected, and will be tried at the next start', e);
	}
}

export interface Booted {
	schema: number;
	/** For a database that is in a group. */
	readonly sync: Sync | null;
	/** Reads the data in a copy of the database, to restore it in a group: the file itself can't be put back there. */
	readonly readCopy: ((path: string) => unknown) | null;
	/** For a server that others sync through. */
	hub: Hub | null;
	/** For a computer that is offered to sync. */
	member: Member | null;
	/** Stops the jobs, waits for a backup being written, folds the WAL back and closes the database. */
	stop(): Promise<void>;
}

// On the global object, so the dev server's module reloads never boot a second time.
const held = globalThis as { __ittracksBoot?: Promise<Booted> };

/** Starts the server once per process; a second call gets the first boot. */
export function boot(cfg: ServerConfig, now = new Date()): Promise<Booted> {
	return (held.__ittracksBoot ??= startServer(cfg, now));
}

/** Every boot step, every time it is called. The server uses boot(); tests call this directly. */
export async function startServer(cfg: ServerConfig, now = new Date()): Promise<Booted> {
	const conn = open(cfg);
	let schema: number;
	let sync: Sync | null;
	try {
		schema = await upToDate(conn, cfg, now);
		setConnection(conn);
		repair(now);
		await correctLevels(cfg, now);
		if (cfg.auth.mode === 'local') seedLocalSession(cfg.auth.sessionHash, now);
		sync = startSync(conn, schema, cfg.migrationsDir);
	} catch (e) {
		setConnection(null);
		if (conn.sqlite.open) conn.sqlite.close();
		if (e instanceof BootError) throw e;
		throw new BootError('boot', errCode(e) || 'error', String((e as Error)?.stack ?? e));
	}
	const stopJobs = startJobs();
	let stopping: Promise<void> | null = null;
	const onShutdown = () => {
		stop().catch((e) => console.error('Stopping failed', e));
	};
	const stop = () =>
		(stopping ??= (async () => {
			process.off('sveltekit:shutdown' as never, onShutdown);
			await stopJobs();
			await sync?.stop();
			try {
				conn.close();
			} catch (e) {
				console.error('Closing the database failed', e);
			}
		})());
	// adapter-node emits this on SIGTERM and SIGINT. The desktop wrapper stops the server itself, and waits.
	process.once('sveltekit:shutdown' as never, onShutdown);
	const host = hostPort();
	if (host) {
		host.onQuit(stop);
		host.send({ type: 'ready', origin: cfg.origin ?? '', schema });
		tellShell(host);
	}
	const restart = async () => {
		await sync?.stop();
		sync = startSync(conn, schema, cfg.migrationsDir);
	};
	return {
		schema,
		get sync() {
			return sync;
		},
		get readCopy() {
			return sync && ((path: string) => readCopy(path, cfg.migrationsDir));
		},
		hub: cfg.syncServer ? createHub({ conn, schema, migrations: cfg.migrationsDir, sync: () => sync, restart }) : null,
		member: cfg.syncVia.length ? createMember({ conn, schema, migrations: cfg.migrationsDir, sync: () => sync, restart }) : null,
		stop
	};
}
