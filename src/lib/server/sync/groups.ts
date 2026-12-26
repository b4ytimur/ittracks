// Starting a group with what a database holds, and joining one. `startSync` (service.ts) runs it from then on.
import { begin, join } from '#lib/sync/engine.ts';
import type { Held } from '#lib/sync/types.ts';
import { keepBeforeRestore } from '../backups';
import type { Conn } from '../db';
import { putSnapshot, upgradeSnapshot } from './snapshot';
import { checkAlone, memberOf, partsOf, saveConfig, type SyncConfig } from './service';

const newId = () => crypto.randomUUID().replaceAll('-', '');

function checkFree(conn: Conn, { account }: SyncConfig) {
	if (memberOf(conn)) throw new Error('This database is in a group already.');
	checkAlone(conn, account);
}

/** Starts a group with what this database holds. Returns its id, which the others join by. */
export function createGroup(conn: Conn, config: SyncConfig, schema: number): string {
	checkFree(conn, config);
	const group = newId();
	const { db, capture, tables } = partsOf(conn, group, config, schema);
	db.transaction(() => {
		capture.install();
		saveConfig(conn, config);
		begin(db, tables, { device: newId(), group, schema });
	});
	return group;
}

/**
 * Starts from what the group shares, in place of what this database shared until now: a copy of the database is kept
 * first. Resolves to why it couldn't, if so: then nothing changed. `migrations`: the folder of this version's.
 */
export async function joinGroup(conn: Conn, config: SyncConfig, group: string, schema: number, migrations: string): Promise<'joined' | 'none' | Held['why']> {
	checkFree(conn, config);
	const parts = partsOf(conn, group, config, schema);
	await keepBeforeRestore();
	parts.capture.install();
	const got = await join(parts, { device: newId(), group }, (bytes) => {
		putSnapshot(conn.sqlite, parts.tables, config.account, bytes, (from) => upgradeSnapshot(from, migrations));
		saveConfig(conn, config);
	});
	if (got !== 'joined') parts.capture.uninstall();
	return got;
}
