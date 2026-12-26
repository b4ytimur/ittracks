import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { newAccountSettings } from './settings';
import { and, asc, eq, lt, ne } from 'drizzle-orm';
import { hash, verify } from '@node-rs/argon2';
import type { Cookies } from '@sveltejs/kit';
import { db } from './db';
import { account, authSession, settings } from './db/schema';
import { LOCAL_SESSION_MS } from '#lib/host/protocol.ts';

export const SESSION_COOKIE = 'ittracks_session';
const SESSION_DAYS = 30;

// The cookie holds a random token; the database only stores its hash.
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
/** The sign-in a session cookie names, as auth_session keeps it: what private habits shown on it hang from. */
export const sessionIdOf = hashToken;

export const accountCount = () => db.select({ id: account.id }).from(account).all().length;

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
/**
 * Gives an account a new password and ends its sign-ins everywhere but here, where `token` is the cookie's: whoever
 * changes it because a device is lost, or someone else knew the old one, has them out. Resolves to how many ended.
 */
export async function changePassword(accountId: string, next: string, token: string | undefined): Promise<number> {
	const passwordHash = await hash(next);
	return db.transaction((tx) => {
		tx.update(account).set({ passwordHash }).where(eq(account.id, accountId)).run();
		return tx.delete(authSession).where(and(eq(authSession.accountId, accountId), ne(authSession.id, hashToken(token ?? '')))).run().changes;
	});
}

/** An account made by the desktop app, which has never had a password. */
export const hasNoPassword = (passwordHash: string) => !passwordHash.startsWith('$argon2');

/** The account id, or null. 'no-password': the account came from the desktop app and has no password yet. */
export async function checkPassword(username: string, password: string): Promise<string | 'no-password' | null> {
	const row = db.select().from(account).where(eq(account.username, username)).get();
	if (!row) return null;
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

export function startSession(accountId: string, cookies: Cookies, secure: boolean) {
	const token = randomBytes(32).toString('base64url');
	const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
	db.insert(authSession).values({ id: hashToken(token), accountId, expiresAt }).run();
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure,
		expires: expiresAt
	});
}

export function readSession(token: string | undefined) {
	if (!token) return null;
	const row = db
		.select({ expiresAt: authSession.expiresAt, id: account.id, username: account.username })
		.from(authSession)
		.innerJoin(account, eq(authSession.accountId, account.id))
		.where(eq(authSession.id, hashToken(token)))
		.get();
	if (!row || row.expiresAt.getTime() < Date.now()) return null;
	return { id: row.id, username: row.username };
}

/** Forgets the sign-ins that are over. They opened nothing any more. */
export const dropExpiredSessions = (now = new Date()) => db.delete(authSession).where(lt(authSession.expiresAt, now)).run().changes;

export function endSession(token: string | undefined, cookies: Cookies) {
	if (token) db.delete(authSession).where(eq(authSession.id, hashToken(token))).run();
	cookies.delete(SESSION_COOKIE, { path: '/' });
}
