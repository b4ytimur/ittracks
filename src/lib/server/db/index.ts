// The database seam. App code imports `db` (Drizzle) and `sqlite` (the connection itself) as before;
// both stand for whichever connection is current. Boot opens the connection and sets it, which lets
// it check and back up the file before anything else touches it, and close it cleanly at quit.
// Under Vitest, with no connection set, a database in memory opens on first use, as before.
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as schema from './schema';
import { withStatements } from './statements';

export type Drizzle = BetterSQLite3Database<typeof schema>;

export interface Conn {
	db: Drizzle;
	sqlite: Database.Database;
	/** The file the data is in. For a copy in memory the one it was made from: what the app keeps beside its database is there. */
	path: string;
	/** Folds the WAL back into the file and closes the connection. */
	close(): void;
}

/** The one way a connection is opened: WAL, foreign keys, and a short wait when another connection writes. */
export function openDb(dbPath: string): Conn {
	if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
	const sqlite = new Database(dbPath);
	sqlite.pragma('journal_mode = WAL');
	sqlite.pragma('foreign_keys = ON');
	sqlite.pragma('busy_timeout = 5000');
	return connOf(sqlite, dbPath, () => dbPath !== ':memory:' && sqlite.pragma('wal_checkpoint(TRUNCATE)'));
}

const connOf = (sqlite: Database.Database, path: string, atClose: () => void = () => {}): Conn => ({
	db: drizzle(withStatements(sqlite), { schema }),
	sqlite,
	path,
	close() {
		if (!sqlite.open) return;
		atClose();
		sqlite.close();
	}
});

/** All the data as it stands, in memory: for what is worked out on it and thrown away. */
export function copyInMemory(from: Conn): Conn {
	const file = from.sqlite.serialize();
	// Bytes 18 and 19 of the file say WAL (2), which a database in memory can't be: 1 is the plain journal.
	file[18] = file[19] = 1;
	const sqlite = new Database(file);
	sqlite.pragma('foreign_keys = ON');
	return connOf(sqlite, from.path);
}

// Kept on the global object, so a module reloaded by the dev server still finds the open connection.
const held = globalThis as { __ittracksConn?: Conn | null };

/** Boot and tests only: make this the connection `db` and `sqlite` stand for. */
export function setConnection(conn: Conn | null) {
	held.__ittracksConn = conn;
}

/** Runs `run` with `db` and `sqlite` standing for this connection. It must not wait for anything, or other requests would read there too. */
export function onConnection<T>(conn: Conn, run: () => T): T {
	const was = held.__ittracksConn;
	held.__ittracksConn = conn;
	try {
		return run();
	} finally {
		held.__ittracksConn = was;
	}
}

/** The current connection. Outside tests, boot must have set one. */
export function connection(): Conn {
	if (held.__ittracksConn) return held.__ittracksConn;
	if (process.env.VITEST) return (held.__ittracksConn = openDb(':memory:'));
	throw new Error('The database is not open yet.');
}

/** A stand-in that forwards every property to the current connection's object, methods bound to it. */
function forward<T extends object>(pick: (c: Conn) => T): T {
	return new Proxy({} as T, {
		get(_t, prop) {
			const target = pick(connection());
			const v = Reflect.get(target, prop, target);
			return typeof v === 'function' && prop !== 'constructor' ? v.bind(target) : v;
		},
		has: (_t, prop) => Reflect.has(pick(connection()), prop)
	});
}

/** Drizzle on the current connection. */
export const db: Drizzle = forward((c) => c.db);
/** The current connection itself, for what Drizzle doesn't do, such as a backup. */
export const sqlite: Database.Database = forward((c) => c.sqlite);
