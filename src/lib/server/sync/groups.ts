// Starting a group with what a database holds, joining one, and leaving it. `startSync` (service.ts) runs it from then on.
import { createCapture } from '#lib/sync/capture.ts';
import { begin, join } from '#lib/sync/engine.ts';
import { serverAddress, signIn, signOut, type Server, type SignIn } from '#lib/sync/http-store.ts';
import type { Held } from '#lib/sync/types.ts';
import { keepBeforeRestore } from '../backups';
import type { Conn } from '../db';
import { secretsBeside } from '../secrets';
import { keepUncounted, userToday } from '../today';
import { putSnapshot, upgradeSnapshot } from './snapshot';
import { checkAlone, configOf, hasLeft, memberOf, partsOf, saveConfig, setLeft, type SyncConfig } from './service';
import { syncDb } from './sync-db';
import { TABLES } from './tables';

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
		keepUncounted(config.account, userToday(config.account));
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

/** Whether signing in there is how this database goes on in the group it is in: it left it, or its key there is no good any more. */
function mayComeBack(conn: Conn, url: string): boolean {
	const store = configOf(conn)?.store;
	return hasLeft(conn) || (store?.kind === 'server' && serverAddress(store.url) === serverAddress(url));
}

/** Gives a key back to the server it is from. When that can't be reached, the computer stays on its list, to be removed there. */
const giveBack = (url: string, key: string) => signOut({ url }, key).catch((e) => console.warn('The server was not told that this computer left', e));

/**
 * Signs in at a server and joins the group it keeps, or goes on in it if this database was in it before. The server's
 * no is thrown (`Refused`). When it doesn't come to joining, nothing here has changed. `startSync` runs it from then on.
 */
export async function joinServer(conn: Conn, account: string, { url, ...who }: Pick<Server, 'url'> & SignIn, schema: number, migrations: string): ReturnType<typeof joinGroup> {
	const self = memberOf(conn);
	if (self && mayComeBack(conn, url)) checkAlone(conn, account);
	else checkFree(conn, account);
	const secrets = secretsBeside(conn.sqlite.name);
	const had = secrets.read(SERVER_KEY);
	const { key, group } = await signIn({ url }, { ...who, device: self?.device });
	const config: SyncConfig = { account, store: { kind: 'server', url, key: SERVER_KEY } };
	let got: Awaited<ReturnType<typeof joinGroup>> | undefined;
	try {
		if (self && self.group !== group) throw new Error('This database is from another group.');
		secrets.write(SERVER_KEY, key);
		return (got = self ? comeBack(conn, config) : await joinGroup(conn, config, group, schema, migrations));
	} finally {
		if (got !== 'joined') secrets.write(SERVER_KEY, had);
		// One of the two is of no use from now on.
		const old = got === 'joined' ? had : key;
		if (old) await giveBack(url, old);
	}
}

/** Goes on in the group this database is in, with what was done here meanwhile. */
function comeBack(conn: Conn, config: SyncConfig): 'joined' {
	conn.sqlite.transaction(() => {
		saveConfig(conn, config);
		setLeft(conn, false);
	})();
	return 'joined';
}

/**
 * Leaves the group: from the next `startSync` on nothing goes out or comes in, and all data stays. What is done here
 * is still recorded, for when it comes back.
 */
export async function leaveGroup(conn: Conn): Promise<void> {
	if (!memberOf(conn)) return;
	setLeft(conn, true);
	const store = configOf(conn)?.store;
	if (store?.kind !== 'server') return;
	const secrets = secretsBeside(conn.sqlite.name);
	const key = secrets.read(store.key);
	secrets.write(store.key, null);
	if (key) await giveBack(store.url, key);
}

/** Leaves it for good: this database is in no group from then on, so it can join another. All data stays. */
export async function forgetGroup(conn: Conn): Promise<void> {
	await leaveGroup(conn);
	createCapture(syncDb(conn.sqlite), TABLES).uninstall();
}
