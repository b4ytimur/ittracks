// This computer as one that syncs, as Settings shows it and changes it. Boot makes one where the config offers a way to
// sync (`syncVia`), and it starts what runs from then on.
import { serverAddress, SyncError } from '#lib/sync/http-store.ts';
import type { Conn } from '../db';
import { forgetGroup, holds, isEmpty, joinServer, leaveGroup } from './groups';
import { configOf, hasLeft, memberOf, type Sync } from './service';

export interface MemberState {
	/** The server it syncs through, by its address; null: it is on its own. */
	server: string | null;
	/** When everything last went through, both ways. */
	at: Date | null;
	/** Why it doesn't now, in a word (`SyncError`). */
	why: string | null;
	/** Something changed here that hasn't gone out. */
	waiting: boolean;
}
export interface Connect {
	/** As typed: https:// may be left out. */
	url: string;
	username: string;
	password: string;
	/** What this computer calls itself there. */
	name: string;
	/** What is here may go, for what the server has. */
	replace: boolean;
}
export type Connected = { joined: true } | { replaces: ReturnType<typeof holds> } | { why: string };

export interface Member {
	state(): MemberState;
	/** Signs in at a server and syncs through it. When that would replace what is here it says so first, and nothing has gone anywhere yet. */
	connect(account: string, ask: Connect): Promise<Connected>;
	/** Stops: all data stays, here and there. */
	leave(): Promise<void>;
	/** Sends and gets now. */
	now(): Promise<void>;
}
export interface MemberParts {
	conn: Conn;
	schema: number;
	/** The folder of this version's migrations. */
	migrations: string;
	/** What syncs this database now; null while it is in no group. */
	sync: () => Sync | null;
	/** Starts it anew, for the group the database is in by then. */
	restart: () => Promise<void>;
}

/** Null for what is no address, or one that would have the password cross the network for anyone to read. */
function addressOf(typed: string): string | null {
	try {
		return serverAddress(/^[a-z][a-z+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
	} catch {
		return null;
	}
}

const whyOf = (e: unknown) => (e instanceof SyncError ? e.why : 'other');

export function createMember({ conn, schema, migrations, sync, restart }: MemberParts): Member {
	/** One at a time: a second press while the first is on its way waits, and then finds how things are. */
	let last: Promise<unknown> = Promise.resolve();
	const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
		const next = last.then(run);
		last = next.catch(() => {});
		return next;
	};
	async function signedIn(account: string, { url: typed, replace, ...who }: Connect): Promise<Connected> {
		const url = addressOf(typed.trim());
		if (!url) return { why: 'address' };
		if (!memberOf(conn) && !replace && !isEmpty(conn)) return { replaces: holds(conn) };
		const join = () => joinServer(conn, account, { url, ...who }, schema, migrations);
		try {
			const got = await join().catch(async (e) => {
				if (whyOf(e) !== 'other-group') throw e;
				// It was in a group before, and what the server has is from another: it starts there like any new computer.
				if (!replace) return null;
				await sync()?.stop();
				await forgetGroup(conn);
				return join();
			});
			if (!got) return { replaces: holds(conn) };
			return got === 'joined' ? { joined: true } : { why: got };
		} catch (e) {
			if (e instanceof SyncError) console.warn(`Signing in to sync failed: ${e.why}`, e.cause ?? '');
			else console.error('Signing in to sync failed', e);
			return { why: whyOf(e) };
		}
	}
	return {
		state() {
			const { at = null, why = null, waiting = false } = sync()?.state() ?? {};
			const store = memberOf(conn) && !hasLeft(conn) ? configOf(conn)?.store : null;
			return { server: store?.kind === 'server' ? store.url : null, at, why, waiting };
		},
		connect: (account, ask) =>
			inTurn(async () => {
				const r = await signedIn(account, ask);
				// Also when it left the group it was in and then couldn't join.
				if ('joined' in r || (sync() && !memberOf(conn))) await restart();
				if ('joined' in r) await sync()?.now();
				return r;
			}),
		leave: () =>
			inTurn(async () => {
				await leaveGroup(conn);
				await restart();
			}),
		now: async () => sync()?.now()
	};
}
