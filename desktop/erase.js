// Deleting everything ittracks keeps on this computer, once the server has stopped: the database,
// every copy of it, the log files and the shell's own settings. Only ittracks's own files go, picked
// by name, so a data or backups folder the person chose keeps anything else that is in it, and a
// folder is removed only once it is empty. Every file step goes through an injected file system,
// so what is removed, and what is left when a step fails, can be tested.
import { readdirSync, rmdirSync, rmSync } from 'node:fs';
import path from 'node:path';

/** @typedef {{ list(dir: string): string[] | null, remove(p: string): void, removeDir(dir: string): void }} EraseFs */

/** @type {EraseFs} */
export const nodeEraseFs = {
	list: (dir) => {
		try {
			return readdirSync(dir);
		} catch {
			return null;
		}
	},
	remove: (p) => rmSync(p, { force: true }),
	// Only an empty folder: rmdir refuses one that still holds anything.
	removeDir: (dir) => rmdirSync(dir)
};

/** The database, the files beside it while it is open, and the keys kept beside it. */
const DB_FILES = new Set(['ittracks.db', 'ittracks.db-wal', 'ittracks.db-shm', 'ittracks.db.lock', 'ittracks.db.partial', 'secrets.json', 'secrets.json.partial']);
/** A copy of the database: automatic, from before a restore or an update, with its WAL files or half written. */
export const isCopy = (/** @type {string} */ name) => /^ittracks-.+\.db(-wal|-shm)?(\.partial)?$/.test(name);
/** What the pre-update folder holds besides copies: the record naming the newest one. */
const PRE_UPDATE_RECORD = new Set(['last.json', 'last.json.partial']);
/** The shell's and the server's logs, and the files they roll over into. */
const isLog = (/** @type {string} */ name) => /^(main|server)(\.1)?\.log$/.test(name);

/**
 * Removes ittracks's files from these folders. Run only once the server has stopped.
 * @param {object} o
 * @param {string} o.data       the data folder: the database and its lock
 * @param {string[]} o.copies   folders that hold copies: the backups folder, and one automatic backups use if the person chose another
 * @param {string} o.logs       the logs folder
 * @param {string[]} [o.files]  single files of the shell's own, such as shell.json
 * @param {EraseFs} [o.fs]
 * @returns {{ left: string[] }} files that could not be removed
 */
export function eraseFiles({ data, copies, logs, files = [], fs = nodeEraseFs }) {
	/** @type {string[]} */
	const left = [];
	/** @param {string} dir @param {(name: string) => boolean} ours */
	const clear = (dir, ours) => {
		for (const name of fs.list(dir) ?? []) {
			if (!ours(name)) continue;
			const p = path.join(dir, name);
			try {
				fs.remove(p);
			} catch {
				left.push(p);
			}
		}
		if (fs.list(dir)?.length === 0) {
			try {
				fs.removeDir(dir);
			} catch {
				// Kept: it can be removed by hand, and holds nothing of ittracks's.
			}
		}
	};
	for (const dir of new Set(copies)) {
		clear(path.join(dir, 'pre-update'), (n) => isCopy(n) || PRE_UPDATE_RECORD.has(n));
		clear(dir, isCopy);
	}
	clear(data, (n) => DB_FILES.has(n));
	clear(logs, isLog);
	for (const file of files) {
		try {
			fs.remove(file);
		} catch {
			left.push(file);
		}
	}
	return { left };
}
