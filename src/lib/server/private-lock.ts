// Private habits in the app: a passcode keeps them hidden on every page until it is given (src/lib/server/withhold.ts
// says what a page gets meanwhile). Shown, they stay shown on that sign-in until hidden again (the title line's open
// padlock), ten minutes with nothing done, or the browser closing: the cookie holding the token lasts only while it is open, and the server forgets the token
// once it is idle. Keys are not touched: a key without private access never sees them at all (core/private.ts).
//
// The passcode is the account's own, not its sign-in password: the desktop app's account has none. A recovery phrase,
// shown once when the passcode is made, can set a new one anywhere; on a server the sign-in password can too.
import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, lt } from 'drizzle-orm';
import { db } from './db';
import { account, authSession, privateLock, privateShown } from './db/schema';
import { hasNoPassword, sessionIdOf } from './auth';
import { WORDS } from './private-words';
import { privateHabitIds } from './core/private';
import { getSettings } from './settings';
import { PASSCODE_TRIES, waitAfter } from './throttle';

/** The cookie holding a shown token. No expiry: the browser drops it when it closes. */
export const SHOWN_COOKIE = 'ittracks_private';
/** Shown private habits hide again after this long with nothing done. */
export const SHOWN_IDLE_MS = 10 * 60_000;
/** The shortest passcode taken. */
export const PASSCODE_MIN = 4;

export const hasPasscode = (accountId: string) => !!db.select({ id: privateLock.accountId }).from(privateLock).where(eq(privateLock.accountId, accountId)).get();

/** Eight words, said and kept in one form: lower case, one space between. */
export const tidyPhrase = (phrase: string) =>
	phrase
		.toLowerCase()
		.split(/[^a-z]+/)
		.filter(Boolean)
		.join(' ');

function newPhrase() {
	return [...randomBytes(8)].map((b) => WORDS[b]).join(' ');
}

/** What a passcode must be, said when it isn't; null when it is. */
export function passcodeProblem(passcode: string, again?: string): string | null {
	if (passcode.trim().length < PASSCODE_MIN) return `A passcode needs at least ${PASSCODE_MIN} characters.`;
	if (again !== undefined && again !== passcode) return "The two passcodes aren't the same.";
	return null;
}

/** Make the account's passcode. Returns the recovery phrase, to be shown once; null if it has one already. */
export async function makePasscode(accountId: string, passcode: string): Promise<string | null> {
	if (hasPasscode(accountId)) return null;
	const phrase = newPhrase();
	const row = { accountId, passcodeHash: await hash(passcode), recoveryHash: await hash(phrase), wrongTries: 0, waitUntil: null };
	db.insert(privateLock).values(row).onConflictDoNothing().run();
	return phrase;
}

/** How many seconds the next try waits, or null when it is taken now. */
function waitLeft(accountId: string, now = Date.now()): number | null {
	const row = db.select({ waitUntil: privateLock.waitUntil }).from(privateLock).where(eq(privateLock.accountId, accountId)).get();
	const until = row?.waitUntil?.getTime() ?? 0;
	return until > now ? Math.ceil((until - now) / 1000) : null;
}

/**
 * A try starts: how many seconds are left when it has to wait, or null, and it counts as wrong until it has passed, so
 * that many at once don't get in before the first is judged.
 */
function started(accountId: string, now = Date.now()): number | null {
	const wait = waitLeft(accountId, now);
	if (wait) return wait;
	const row = db.select({ wrongTries: privateLock.wrongTries }).from(privateLock).where(eq(privateLock.accountId, accountId)).get();
	const wrongTries = (row?.wrongTries ?? 0) + 1;
	const next = waitAfter(PASSCODE_TRIES, wrongTries);
	db.update(privateLock).set({ wrongTries, waitUntil: next ? new Date(now + next) : null }).where(eq(privateLock.accountId, accountId)).run();
	return null;
}

/** It was right: the count starts over. */
const passed = (accountId: string) => db.update(privateLock).set({ wrongTries: 0, waitUntil: null }).where(eq(privateLock.accountId, accountId)).run();

export type Tried = { ok: true } | { ok: false; wait: number | null };

/** Check the passcode. */
export async function checkPasscode(accountId: string, passcode: string): Promise<Tried> {
	const row = db.select().from(privateLock).where(eq(privateLock.accountId, accountId)).get();
	if (!row) return { ok: false, wait: null };
	const wait = started(accountId);
	if (wait) return { ok: false, wait };
	if (!(await verify(row.passcodeHash, passcode).catch(() => false))) return { ok: false, wait: waitLeft(accountId) };
	passed(accountId);
	return { ok: true };
}

/** Change the passcode, given the one there is now. */
export async function changePasscode(accountId: string, current: string, next: string): Promise<Tried> {
	const tried = await checkPasscode(accountId, current);
	if (tried.ok) db.update(privateLock).set({ passcodeHash: await hash(next) }).where(eq(privateLock.accountId, accountId)).run();
	return tried;
}

/** Whether the sign-in password can set a new passcode: on a server's account, not the desktop app's, which has none. */
export function passwordCanReset(accountId: string) {
	const row = db.select({ passwordHash: account.passwordHash }).from(account).where(eq(account.id, accountId)).get();
	return !!row && !hasNoPassword(row.passwordHash);
}

/**
 * Set a new passcode with the recovery phrase or the sign-in password. Either way the phrase is new too (the old one may
 * have been seen), and every sign-in's shown private habits hide. Returns the new phrase to show once.
 */
export async function resetPasscode(accountId: string, proof: { phrase: string } | { password: string }, next: string): Promise<{ ok: true; phrase: string } | { ok: false; wait: number | null }> {
	const row = db.select().from(privateLock).where(eq(privateLock.accountId, accountId)).get();
	if (!row) return { ok: false, wait: null };
	const wait = started(accountId);
	if (wait) return { ok: false, wait };
	let right = false;
	if ('phrase' in proof) right = await verify(row.recoveryHash, tidyPhrase(proof.phrase)).catch(() => false);
	else if (passwordCanReset(accountId)) {
		const acc = db.select({ passwordHash: account.passwordHash }).from(account).where(eq(account.id, accountId)).get();
		right = !!acc && (await verify(acc.passwordHash, proof.password).catch(() => false));
	}
	if (!right) return { ok: false, wait: waitLeft(accountId) };
	const phrase = newPhrase();
	db.update(privateLock).set({ passcodeHash: await hash(next), recoveryHash: await hash(phrase), wrongTries: 0, waitUntil: null }).where(eq(privateLock.accountId, accountId)).run();
	hideAll(accountId);
	return { ok: true, phrase };
}

/** Hide private habits on every sign-in of the account. */
function hideAll(accountId: string) {
	const sessions = db.select({ id: authSession.id }).from(authSession).where(eq(authSession.accountId, accountId)).all();
	for (const s of sessions) db.delete(privateShown).where(eq(privateShown.sessionId, s.id)).run();
}

/**
 * Show private habits on this sign-in, given the passcode. Returns the token for the cookie, or why not: a wrong passcode
 * (and how long the next try waits), or no passcode made yet.
 */
export async function showPrivate(accountId: string, sessionToken: string | undefined, passcode: string, now = Date.now()): Promise<{ ok: true; token: string } | { ok: false; wait: number | null }> {
	if (!sessionToken) return { ok: false, wait: null };
	const tried = await checkPasscode(accountId, passcode);
	if (!tried.ok) return tried;
	const token = randomBytes(24).toString('base64url');
	db.delete(privateShown).where(lt(privateShown.expiresAt, new Date(now))).run();
	db.insert(privateShown).values({ id: sessionIdOf(token), sessionId: sessionIdOf(sessionToken), expiresAt: new Date(now + SHOWN_IDLE_MS) }).run();
	return { ok: true, token };
}

/** Hide them again on this sign-in. */
export function hidePrivate(token: string | undefined) {
	if (token) db.delete(privateShown).where(eq(privateShown.id, sessionIdOf(token))).run();
}

/** Whether private habits are shown on this sign-in; each time they are, the ten idle minutes start again. */
export function readShown(sessionToken: string | undefined, token: string | undefined, now = Date.now()): boolean {
	if (!sessionToken || !token) return false;
	const where = and(eq(privateShown.id, sessionIdOf(token)), eq(privateShown.sessionId, sessionIdOf(sessionToken)), gt(privateShown.expiresAt, new Date(now)));
	const row = db.select({ id: privateShown.id }).from(privateShown).where(where).get();
	if (!row) return false;
	db.update(privateShown).set({ expiresAt: new Date(now + SHOWN_IDLE_MS) }).where(eq(privateShown.id, row.id)).run();
	return true;
}

/** What a page of the app may show of private habits (App.Locals.privacy). */
export interface Privacy {
	/** The account has a passcode. Without one private habits show as any other: only keys are kept from them. */
	passcode: boolean;
	/** Private habits, and every habit inside one: all of them, shown or not. */
	all: ReadonlySet<string>;
	/** Shown on this sign-in, with the passcode. */
	shown: boolean;
	/** Kept from this page: `all` while locked, else none. */
	locked: ReadonlySet<string>;
	/** Locked, and set to leave no sign of them on Today and in routines (Settings › Private habits). */
	quiet: boolean;
}

const NONE: ReadonlySet<string> = new Set();

/** The privacy of one request of the app, signed in with a session (not a quick-log link's key). */
export function privacyOf(accountId: string, sessionToken: string | undefined, token: string | undefined, now = Date.now()): Privacy {
	const all = privateHabitIds(accountId);
	const passcode = all.size > 0 && hasPasscode(accountId);
	const shown = passcode && readShown(sessionToken, token, now);
	const locked = passcode && !shown ? all : NONE;
	return { passcode, all, shown, locked, quiet: locked.size > 0 && !!getSettings(accountId).privateQuiet };
}

/** A mark of which habits a passcode hides, another one whenever that changes; none while nothing hides. */
export const privateSet = (p: Pick<Privacy, 'passcode' | 'all'>): string | undefined =>
	p.passcode ? createHash('sha256').update([...p.all].sort().join()).digest('hex').slice(0, 16) : undefined;
