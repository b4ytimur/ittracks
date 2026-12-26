import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { newAccountSettings } from './settings';
import { and, asc, desc, eq, gt, inArray, lt, ne, type SQL } from 'drizzle-orm';
import { hash, verify } from '@node-rs/argon2';
import type { Cookies } from '@sveltejs/kit';
import { db } from './db';
import { account, authSession, pushSubscription, settings } from './db/schema';
import { revokeKeys } from './core/tokens';
import { LOCAL_SESSION_MS } from '#lib/host/protocol.ts';
import { deviceName } from '#lib/device-name.ts';

export const SESSION_COOKIE = 'ittracks_session';
const SESSION_DAYS = 30;
/** How often a device's last visit is written down, in ms: who reads it wants the day. */
const SEEN_MS = 3_600_000;

// The cookie holds a random token; the database only stores its hash.
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
/** The sign-in a session cookie names, as auth_session keeps it: what private habits shown on it hang from. */
export const sessionIdOf = hashToken;

export const accountCount = () => db.select({ id: account.id }).from(account).all().length;
/** Where someone who isn't signed in goes: to make the first account, or to sign in. */
export const signInPath = () => (accountCount() === 0 ? '/setup' : '/login');

/** The account and its settings, together or not at all. */
function insertAccount(username: string, passwordHash: string) {
	const id = randomUUID();
	db.transaction((tx) => {
		tx.insert(account).values({ id, username, passwordHash }).run();
		tx.insert(settings).values({ accountId: id, data: newAccountSettings() }).run();
	});
	return id;
}

export async function createAccount(username: string, password: string) {
	return insertAccount(username, await hash(password));
}

/** The desktop app's account has no password: this marks it, and no password ever matches it. */
export const NO_PASSWORD = '!local';
/** Its sign-ins but the one `token`, a cookie's, is for. */
const othersOf = (accountId: string, token: string | undefined) => and(eq(authSession.accountId, accountId), ne(authSession.id, hashToken(token ?? '')));

/**
 * Logs out, and ends the reminders of the devices it was on: they name habits on the lock screen of who may not have them
 * any more. Signed in again, a device has them back by itself (`unheardOf`). Resolves to how many sign-ins ended.
 */
function end(which: SQL | undefined): number {
	return db.transaction((tx) => {
		tx.delete(pushSubscription).where(inArray(pushSubscription.signIn, tx.select({ id: authSession.id }).from(authSession).where(which))).run();
		return tx.delete(authSession).where(which).run().changes;
	});
}

export interface SignedIn {
	id: string;
	name: string | null;
	createdAt: Date | null;
	lastUsedAt: Date | null;
}
/** The other devices an account is signed in on, the one used last first. */
export const signedInElsewhere = (accountId: string, token: string | undefined, now = new Date()): SignedIn[] =>
	db
		.select({ id: authSession.id, name: authSession.name, createdAt: authSession.createdAt, lastUsedAt: authSession.lastUsedAt })
		.from(authSession)
		.where(and(othersOf(accountId, token), gt(authSession.expiresAt, now)))
		.orderBy(desc(authSession.lastUsedAt), desc(authSession.expiresAt))
		.all();
/** Logs out one of them, or all without an `id`. Resolves to how many. */
export const logOutElsewhere = (accountId: string, token: string | undefined, id?: string): number =>
	end(and(othersOf(accountId, token), id === undefined ? undefined : eq(authSession.id, id)));

/**
 * Gives an account a new password and ends its sign-ins everywhere but here, where `token` is the cookie's: whoever
 * changes it because a device is lost, or someone else knew the old one, has them out. Its keys go on, unless `keys`
 * says to revoke them too. Resolves to how many of each ended.
 */
export async function changePassword(accountId: string, next: string, token: string | undefined, { keys = false } = {}): Promise<{ signedOut: number; revoked: number }> {
	const passwordHash = await hash(next);
	return db.transaction((tx) => {
		tx.update(account).set({ passwordHash }).where(eq(account.id, accountId)).run();
		return { signedOut: end(othersOf(accountId, token)), revoked: keys ? revokeKeys(accountId) : 0 };
	});
}

/** An account made by the desktop app, which has never had a password. */
export const hasNoPassword = (passwordHash: string) => !passwordHash.startsWith('$argon2');

/** What a name nobody has is checked against, so that it takes as long as one somebody has. Made once. */
let nobody: Promise<string> | undefined;

/** The account id, or null. 'no-password': the account came from the desktop app and has no password yet. */
export async function checkPassword(username: string, password: string): Promise<string | 'no-password' | null> {
	const row = db.select().from(account).where(eq(account.username, username)).get();
	if (!row) {
		await verify(await (nobody ??= hash(randomBytes(32).toString('base64url'))), password);
		return null;
	}
	// verify throws on anything that isn't an argon2 hash, such as the desktop's marker.
	if (hasNoPassword(row.passwordHash)) return 'no-password';
	return (await verify(row.passwordHash, password)) ? row.id : null;
}

/** The desktop's one account: the first there is, or a new one with no password. */
export function ensureLocalAccount(): string {
	return db.transaction((tx) => {
		const first = tx.select({ id: account.id }).from(account).orderBy(asc(account.createdAt), asc(account.id)).get();
		if (first) return first.id;
		const id = randomUUID();
		tx.insert(account).values({ id, username: 'local', passwordHash: NO_PASSWORD }).run();
		tx.insert(settings).values({ accountId: id, data: newAccountSettings() }).run();
		return id;
	});
}

/**
 * The desktop's sign-in, seeded at boot: the shell keeps a token in memory and sets it as the
 * window's cookie; the server gets only its hash. Every other session goes, so a cookie from an
 * earlier launch, or one copied out of the app, no longer works.
 */
export function seedLocalSession(sessionHash: string, now = new Date()) {
	const accountId = ensureLocalAccount();
	const expiresAt = new Date(now.getTime() + LOCAL_SESSION_MS);
	db.transaction((tx) => {
		tx.delete(authSession).where(ne(authSession.id, sessionHash)).run();
		tx.insert(authSession)
			.values({ id: sessionHash, accountId, expiresAt })
			.onConflictDoUpdate({ target: authSession.id, set: { accountId, expiresAt } })
			.run();
	});
	return accountId;
}

/** `agent`: the browser's own words for itself. */
export function startSession(accountId: string, cookies: Cookies, secure: boolean, agent: string | null) {
	const token = randomBytes(32).toString('base64url');
	const now = new Date();
	const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
	db.insert(authSession).values({ id: hashToken(token), accountId, expiresAt, name: deviceName(agent ?? ''), createdAt: now, lastUsedAt: now }).run();
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure,
		expires: expiresAt
	});
}

export function readSession(token: string | undefined, now = new Date()) {
	if (!token) return null;
	const row = db
		.select({ expiresAt: authSession.expiresAt, lastUsedAt: authSession.lastUsedAt, id: account.id, username: account.username })
		.from(authSession)
		.innerJoin(account, eq(authSession.accountId, account.id))
		.where(eq(authSession.id, hashToken(token)))
		.get();
	if (!row || row.expiresAt < now) return null;
	if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > SEEN_MS) db.update(authSession).set({ lastUsedAt: now }).where(eq(authSession.id, hashToken(token))).run();
	return { id: row.id, username: row.username };
}

/** Forgets the sign-ins that are over. They opened nothing any more. */
export const dropExpiredSessions = (now = new Date()) => db.delete(authSession).where(lt(authSession.expiresAt, now)).run().changes;

export function endSession(token: string | undefined, cookies: Cookies) {
	if (token) end(eq(authSession.id, hashToken(token)));
	cookies.delete(SESSION_COOKIE, { path: '/' });
}
