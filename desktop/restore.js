// Putting a copy back in place of the database, while the server is stopped. The data as it is now
// is kept first, under the name Settings › Backups lists as "Before a restore", so a restore can
// always be undone. Every file step goes through an injected file system, so the order and each
// failure can be tested.
import { copyFileSync, existsSync, mkdirSync, openSync, readSync, closeSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

/** @typedef {{ exists(p: string): boolean, copy(from: string, to: string): void, rename(from: string, to: string): void, remove(p: string): void, mkdir(p: string): void, head(p: string, n: number): Buffer }} RestoreFs */

/** @type {RestoreFs} */
export const nodeFs = {
	exists: existsSync,
	copy: (from, to) => copyFileSync(from, to),
	rename: renameSync,
	remove: (p) => rmSync(p, { force: true }),
	mkdir: (p) => void mkdirSync(p, { recursive: true }),
	head: (p, n) => {
		const fd = openSync(p, 'r');
		try {
			const buf = Buffer.alloc(n);
			const read = readSync(fd, buf, 0, n, 0);
			return buf.subarray(0, read);
		} finally {
			closeSync(fd);
		}
	}
};

/** The same name the server gives the copy it keeps before an import (src/lib/server/backups.ts). @param {Date} at */
export const beforeRestoreName = (at) => `ittracks-before-restore-${at.toISOString().slice(0, 19).replace(/:/g, '-')}Z.db`;

const SQLITE_HEADER = 'SQLite format 3\0';

/**
 * Puts `source` in place of the database at `dbPath`. Run only after the server stopped cleanly.
 * Order: copy the source beside the database (a failed copy changes nothing), move the current
 * database and its WAL files into the backups folder, then rename the copy into place; if that
 * last step fails, the current database is moved back.
 * @param {{ dbPath: string, backupsDir: string, source: string, now?: Date, fs?: RestoreFs }} o
 * @returns {{ kept: string | null }} the copy of the data as it was, if there was any
 */
export function restoreFiles({ dbPath, backupsDir, source, now = new Date(), fs = nodeFs }) {
	if (fs.head(source, SQLITE_HEADER.length).toString('latin1') !== SQLITE_HEADER) throw new Error("That file isn't an ittracks backup.");
	const part = `${dbPath}.partial`;
	fs.copy(source, part);
	/** @type {string | null} */
	let kept = null;
	/** @type {[string, string][]} */
	const moved = [];
	try {
		if (fs.exists(dbPath)) {
			fs.mkdir(backupsDir);
			kept = path.join(backupsDir, beforeRestoreName(now));
			for (const ext of ['', '-wal', '-shm']) {
				if (!fs.exists(dbPath + ext)) continue;
				fs.rename(dbPath + ext, kept + ext);
				moved.push([kept + ext, dbPath + ext]);
			}
		}
		fs.rename(part, dbPath);
	} catch (e) {
		for (const [from, to] of moved.reverse()) {
			try {
				fs.rename(from, to);
			} catch {
				// Left in the backups folder under its before-restore name, where the list shows it.
			}
		}
		fs.remove(part);
		throw e;
	}
	return { kept };
}
