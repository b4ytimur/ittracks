// This computer as one that syncs, as Settings shows it and changes it. Boot makes one where the config offers a way to
// sync (`syncVia`), and it starts what runs from then on.
import { serverAddress, SyncError, type Holds } from '#lib/sync/http-store.ts';
import type { Conn } from '../db';
import { forgetGroup, holds, joinServer, leaveGroup, whichGoesOn, type Keep } from './groups';
import { putBack, type Own } from './own';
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
	/** The server is too old to read what this computer sends. */
	unread: boolean;
}
export interface Connect {
	/** As typed: https:// may be left out. */
	url: string;
	username: string;
	password: string;
	/** What this computer calls itself there. */
	name: string;
	/** Whose data goes on, once someone has said. */
	keep?: Keep;
}
/** asks: both have data, and only one can go on. */
export type Connected = { joined: true } | { asks: Record<Keep, Holds> } | { why: string };

export interface Member {
	state(): MemberState;
	/** Signs in at a server and syncs through it. When both have data it says so first, and nothing has changed on either yet. */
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
	async function signedIn(account: string, { url: typed, keep, ...who }: Connect): Promise<Exclude<Connected, { joined: true }> | { joined: true; own?: Own }> {
		const url = addressOf(typed.trim());
		if (!url) return { why: 'address' };
		const join = () => joinServer(conn, account, { url, keep, ...who }, schema, migrations);
		try {
			let got = await join();
			if ('theirs' in got && memberOf(conn) && whichGoesOn(holds(conn), got.theirs, keep)) {
				// It was in a group before, and what the server has is from another: it starts there like any new computer.
				await sync()?.stop();
				await forgetGroup(conn);
				got = await join();
			}
			return 'theirs' in got ? { asks: { mine: holds(conn), theirs: got.theirs } } : got;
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
			return { server: store?.kind === 'server' ? store.url : null, at, why, waiting, unread: sync()?.unread() ?? false };
		},
		connect: (account, ask) =>
			inTurn(async () => {
				const r = await signedIn(account, ask);
				// Also when it left the group it was in and then couldn't join.
				if ('joined' in r || (sync() && !memberOf(conn))) await restart();
				if (!('joined' in r)) return r;
				await sync()?.now();
				if (!r.own) return { joined: true };
				try {
					await putBack(account, r.own);
				} catch (e) {
					console.error('What was here could not be put in place of what the server has', e);
					return { why: 'not-back' };
				}
				await sync()?.now();
				return { joined: true };
			}),
		leave: () =>
			inTurn(async () => {
				await leaveGroup(conn);
				await restart();
			}),
		now: async () => sync()?.now()
	};
}
