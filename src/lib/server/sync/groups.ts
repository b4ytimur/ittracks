// Starting a group with what a database holds, and joining one. `startSync` (service.ts) runs it from then on.
import { begin, join } from '#lib/sync/engine.ts';
import { signIn, type Server, type SignIn } from '#lib/sync/http-store.ts';
import type { Held } from '#lib/sync/types.ts';
import { keepBeforeRestore } from '../backups';
import type { Conn } from '../db';
import { secretsBeside } from '../secrets';
import { putSnapshot, upgradeSnapshot } from './snapshot';
import { checkAlone, memberOf, partsOf, saveConfig, type SyncConfig } from './service';

const newId = () => crypto.randomUUID().replaceAll('-', '');

function checkFree(conn: Conn, account: string) {
	if (memberOf(conn)) throw new Error('This database is in a group already.');
	checkAlone(conn, account);
}

/** Starts a group with what this database holds. Returns its id, which the others join by. */
export function createGroup(conn: Conn, config: SyncConfig, schema: number): string {
	checkFree(conn, config.account);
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
	checkFree(conn, config.account);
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

/** The secret with this computer's key on the server it syncs through. */
const SERVER_KEY = 'sync-server';
/** Signs in at a server, and joins the group it keeps. The server's no is thrown (`Refused`), and the key kept only once this has joined. */
export async function joinServer(conn: Conn, account: string, { url, ...who }: Pick<Server, 'url'> & SignIn, schema: number, migrations: string): ReturnType<typeof joinGroup> {
	checkFree(conn, account);
	const { key, group } = await signIn({ url }, who);
	const secrets = secretsBeside(conn.sqlite.name);
	secrets.write(SERVER_KEY, key);
	let got: Awaited<ReturnType<typeof joinGroup>> | undefined;
	try {
		return (got = await joinGroup(conn, { account, store: { kind: 'server', url, key: SERVER_KEY } }, group, schema, migrations));
	} finally {
		if (got !== 'joined') secrets.write(SERVER_KEY, null);
	}
}
