// One server per database file. The lock is a small SQLite file beside the database, held with an
// exclusive lock for as long as the server runs. The OS drops the lock with the process, so a
// crash leaves nothing stale behind.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/**
 * Takes the lock, or returns null when another process holds it.
 * @param {string} file  e.g. <data>/ittracks.db.lock
 * @returns {{ release: () => void } | null}
 */
export function takeLock(file) {
	const Database = require('better-sqlite3');
	const db = new Database(file, { timeout: 0 });
	try {
		db.pragma('locking_mode = EXCLUSIVE');
		// The first write takes the exclusive lock, and EXCLUSIVE mode keeps it.
		db.exec('CREATE TABLE IF NOT EXISTS held (pid INTEGER, at TEXT)');
		db.prepare('INSERT INTO held VALUES (?, ?)').run(process.pid, new Date().toISOString());
		db.exec('DELETE FROM held WHERE rowid < (SELECT max(rowid) FROM held)');
	} catch (e) {
		db.close();
		if (/** @type {{ code?: string }} */ (e).code === 'SQLITE_BUSY') return null;
		throw e;
	}
	return { release: () => db.open && db.close() };
}
