// The data in a copy of the database, as an export of it. A computer that syncs can't have the file itself put
// back: everything that was sent since would come in again, and nothing would have changed. Its data can be
// restored, which says for every device what is there again and what is gone.
import { copyFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { ActionError, appActor } from '../core/actor';
import { exportJson } from '../core/export';
import { connection, openDb, setConnection } from '../db';
import { migrationState, readJournal } from '../db/migrations';
import { account } from '../db/schema';
import { pauseRecording } from './service';

/** Reads the copy at `path`, brought up to date on the side: the file stays as it is. `migrations`: the folder of this version's. */
export function readCopy(path: string, migrations: string): unknown {
	const dir = mkdtempSync(join(tmpdir(), 'ittracks-copy-'));
	const here = connection();
	try {
		const file = join(dir, 'copy.db');
		copyFileSync(path, file);
		const copy = openDb(file);
		try {
			if (migrationState(copy.sqlite, readJournal(migrations)).newer) throw new ActionError('invalid', 'That copy was made by a newer ittracks. Update this one first.');
			pauseRecording(copy);
			migrate(copy.db, { migrationsFolder: migrations });
			const [only, more] = copy.db.select({ id: account.id }).from(account).limit(2).all();
			if (!only || more) throw new ActionError('invalid', only ? 'More than one person has data in that copy.' : 'There is nothing in that copy.');
			setConnection(copy);
			return JSON.parse(JSON.stringify({ ...exportJson(appActor(only.id)), exportedAt: statSync(path).mtime }));
		} finally {
			setConnection(here);
			copy.close();
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
