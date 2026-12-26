// Signing in: a wait after a few wrong passwords, for the username and for where they come from, and what is left of
// a sign-in once it is over.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { actorForKey, createKey } from './core/tokens';
import { changePassword, checkPassword, createAccount, dropExpiredSessions, endSession, logOutElsewhere, NO_PASSWORD, readSession, SESSION_COOKIE, sessionIdOf, signedInElsewhere, startSession } from './auth';
import { db } from './db';
import { account, authSession, pushSubscription } from './db/schema';
import { startJobs } from './jobs';
import { unheardOf, webpushNotifier } from './notify';
import { subscribe } from './push';
import { createSignIn } from './sign-in';

const RIGHT = 'correct horse battery';
let me: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('me', RIGHT);
});

describe('signing in', () => {
	/** Answers for the password without a database, and with a clock turned by hand. */
	function door() {
		const at = { now: 0, asked: 0 };
		const signIn = createSignIn(
			async (name, password) => (at.asked++, name === 'app' ? 'no-password' : password === RIGHT ? name : null),
			() => at.now
		);
		return { at, signIn, wrong: async (n: number, name: string, address: string | null = null) => { for (let i = 0; i < n; i++) await signIn(name, 'guess', address); } };
	}
	it('has the sixth try after five wrong passwords wait, also with the right one, and then takes it', async () => {
		const { at, signIn, wrong } = door();
		await wrong(4, 'me');
		expect(await signIn('me', 'guess', null)).toEqual({ refused: 'password' });
		expect(await signIn('me', RIGHT, null)).toEqual({ wait: 1000 });
		// Nothing was looked up for it.
		expect(at.asked).toBe(5);
		expect(await signIn('you', RIGHT, null)).toEqual({ account: 'you' });
		at.now = 1000;
		expect(await signIn('me', RIGHT, null)).toEqual({ account: 'me' });
		await wrong(4, 'me');
		expect(await signIn('me', RIGHT, null)).toEqual({ account: 'me' });
	});
	it('doesn’t let many at once in before the first is judged', async () => {
		const { signIn } = door();
		const all = await Promise.all(Array.from({ length: 8 }, () => signIn('me', 'guess', null)));
		expect(all.filter((r) => 'wait' in r)).toHaveLength(3);
	});
	it('has an address wait that tries many names, and nobody else', async () => {
		const { signIn, wrong } = door();
		for (let i = 0; i < 19; i++) await wrong(1, `name ${i}`, '10.0.0.1');
		expect(await signIn('name 19', 'guess', '10.0.0.1')).toEqual({ refused: 'password' });
		expect(await signIn('me', RIGHT, '10.0.0.1')).toEqual({ wait: 1000 });
		expect(await signIn('me', RIGHT, '10.0.0.2')).toEqual({ account: 'me' });
	});
	it('never waits for an account that has no password yet', async () => {
		const { signIn } = door();
		for (let i = 0; i < 12; i++) expect(await signIn('app', 'anything', '10.0.0.1')).toEqual({ refused: 'no-password' });
	});
});

describe('the sign-in page', () => {
	async function post(fields: Record<string, string>, getClientAddress: () => string = () => '10.0.0.9') {
		const { actions } = await import('../../routes/login/+page.server');
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		const set = vi.fn();
		const event = { request: new Request('http://x/login', { method: 'POST', body }), cookies: { set }, url: new URL('http://x/login'), getClientAddress };
		const answer = await (actions.default as unknown as (e: unknown) => Promise<unknown>)(event).catch((e: unknown) => e);
		return { answer, token: set.mock.calls[0]?.[1] as string | undefined };
	}
	it('says how long to wait, and signs in where the address isn’t known', async () => {
		const unknown = () => {
			throw new Error('no such header');
		};
		const { answer, token } = await post({ username: 'me', password: RIGHT }, unknown);
		expect(answer).toMatchObject({ status: 303, location: '/' });
		expect(readSession(token)?.id).toBe(me);
		db.insert(account).values({ id: 'app', username: 'app', passwordHash: NO_PASSWORD }).run();
		expect((await post({ username: 'app', password: 'x' })).answer).toMatchObject({ status: 400, data: { forgot: false } });
		for (let i = 0; i < 5; i++) expect((await post({ username: 'me', password: 'guess' })).answer).toMatchObject({ status: 400, data: { error: 'Wrong username or password.', forgot: true } });
		const waits = await post({ username: 'me', password: RIGHT });
		expect(waits.answer).toMatchObject({ status: 429, data: { error: 'Too many tries. Try again in a second.', username: 'me' } });
		expect(waits.token).toBeUndefined();
	});
});

/** A device signs in, and has its cookie. */
function signedIn(accountId: string, agent: string | null = null): string {
	const set = vi.fn();
	startSession(accountId, { set } as never, false, agent);
	return set.mock.calls[0][1];
}

describe('the devices signed in', () => {
	const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
	it('are listed but for this one, the last used first, and can each be logged out from here', async () => {
		db.delete(authSession).run();
		const other = await createAccount('somebody', RIGHT);
		const [here, phone, unknown, theirs] = [signedIn(me), signedIn(me, IPHONE), signedIn(me, 'curl/8'), signedIn(other)];
		db.insert(authSession).values([{ id: 'from-before', accountId: me, expiresAt: new Date(Date.now() + 60_000) }, { id: 'over', accountId: me, expiresAt: new Date(Date.now() - 60_000) }]).run();
		const list = () => signedInElsewhere(me, here);
		const later = new Date(Date.now() + 2 * 3_600_000);
		readSession(phone, later);
		// Not written down again within the hour.
		readSession(phone, new Date(later.getTime() + 60_000));
		expect(list().map((s) => [s.name, !!s.createdAt, s.lastUsedAt?.getTime()])).toEqual([['iPhone, Safari', true, Math.floor(later.getTime() / 1000) * 1000], [null, true, expect.any(Number)], [null, false, undefined]]);

		const [first] = list();
		expect([logOutElsewhere(other, theirs, first.id), logOutElsewhere(me, phone, first.id)]).toEqual([0, 0]);
		expect(logOutElsewhere(me, here, first.id)).toBe(1);
		expect([here, phone, unknown, theirs].map((t) => !!readSession(t))).toEqual([true, false, true, true]);
		logOutElsewhere(me, here);
		expect([here, unknown, theirs].map((t) => !!readSession(t))).toEqual([true, false, true]);
		expect(list()).toEqual([]);
	});
});

describe('reminders of a device', () => {
	const browser = (n: string) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: 'x', auth: 'y' } });
	const known = () => db.select({ at: pushSubscription.endpoint }).from(pushSubscription).all().map((s) => s.at.split('/').at(-1)).sort();
	it('end where it is logged out, here or from afar, and go on once it says so on its next sign-in', async () => {
		db.delete(authSession).run();
		const [here, phone, laptop] = [signedIn(me), signedIn(me), signedIn(me)];
		const add = (token: string, n: string) => webpushNotifier().add(me, browser(n), sessionIdOf(token));
		expect(unheardOf(sessionIdOf(phone))).toEqual(expect.any(String));
		for (const [token, n] of [[here, 'here'], [phone, 'phone'], [laptop, 'laptop']]) expect(add(token, n)).toBe('');
		// Set up before it was kept which sign-in it is on: nobody knows whose it is, so it stays.
		subscribe(me, browser('before'));
		expect([here, phone].map((t) => unheardOf(sessionIdOf(t)))).toEqual([null, null]);

		logOutElsewhere(me, here, sessionIdOf(phone));
		expect(known()).toEqual(['before', 'here', 'laptop']);
		const again = signedIn(me);
		expect(unheardOf(sessionIdOf(again))).toEqual(expect.any(String));
		add(again, 'phone');
		await changePassword(me, RIGHT, here);
		expect(known()).toEqual(['before', 'here']);
		endSession(here, { delete: vi.fn() } as never);
		expect(known()).toEqual(['before']);
	});
	it('go on after its sign-in ran out: nobody logged it out', () => {
		db.delete(pushSubscription).run();
		const token = signedIn(me);
		webpushNotifier().add(me, browser('phone'), sessionIdOf(token));
		dropExpiredSessions(new Date(Date.now() + 31 * 86_400_000));
		expect([readSession(token), known()]).toEqual([null, ['phone']]);
	});
});

describe('a new password', () => {
	async function change(token: string, current: string, next: string, more: Record<string, string> = {}) {
		const { actions } = await import('../../routes/(app)/settings/+page.server');
		const body = new FormData();
		body.set('current', current);
		body.set('next', next);
		for (const [k, v] of Object.entries(more)) body.set(k, v);
		const event = { request: new Request('http://x/settings', { method: 'POST', body }), locals: { account: { id: me, username: 'me' } }, cookies: { get: (name: string) => (name === SESSION_COOKIE ? token : undefined) } };
		return (actions.password as unknown as (e: unknown) => Promise<unknown>)(event);
	}
	it('signs out every other device of that account, and not this one', async () => {
		db.delete(authSession).run();
		const other = await createAccount('other', RIGHT);
		const [here, phone, laptop, theirs] = [me, me, me, other].map((id) => signedIn(id));
		const on = () => [here, phone, laptop, theirs].map((t) => !!readSession(t));
		expect(await change(here, 'wrong', 'a new password')).toMatchObject({ status: 400 });
		expect(await change(here, RIGHT, 'short')).toMatchObject({ status: 400 });
		expect(on()).toEqual([true, true, true, true]);
		expect(await change(here, RIGHT, 'a new password')).toEqual({ signedOut: 2, revoked: 0 });
		expect(on()).toEqual([true, false, false, true]);
		expect([await checkPassword('me', RIGHT), await checkPassword('me', 'a new password')]).toEqual([null, me]);
	});
	it('revokes the account’s keys only when asked to, and only once it is changed', async () => {
		const other = await createAccount('someone', RIGHT);
		const [mine, second, theirs] = [me, me, other].map((id) => createKey(id, { name: 'Phone', scopes: ['log'], habitIds: null }) as { secret: string });
		const work = () => [mine, second, theirs].map((k) => !!actorForKey(k.secret));
		const here = signedIn(me);
		await changePassword(me, RIGHT, here);
		expect(await change(here, 'wrong', 'a new password', { keys: 'on' })).toMatchObject({ status: 400 });
		expect(await change(here, RIGHT, 'short', { keys: 'on' })).toMatchObject({ status: 400 });
		expect(await change(here, RIGHT, 'a new password')).toMatchObject({ revoked: 0 });
		expect(work()).toEqual([true, true, true]);
		expect(await change(here, 'a new password', RIGHT, { keys: 'on' })).toEqual({ signedOut: 0, revoked: 2 });
		expect(work()).toEqual([false, false, true]);
	});
});

describe('a sign-in that is over', () => {
	const at = (id: string, ms: number) => db.insert(authSession).values({ id, accountId: me, expiresAt: new Date(Date.now() + ms) }).run();
	const left = () => db.select({ id: authSession.id }).from(authSession).all().map((s) => s.id).filter((id) => id.startsWith('s-'));
	it('is forgotten, and no other', async () => {
		at('s-over', -60_000);
		at('s-on', 60_000);
		expect(dropExpiredSessions()).toBe(1);
		expect(left()).toEqual(['s-on']);
		at('s-over', -60_000);
		const stop = startJobs();
		expect(left()).toEqual(['s-on']);
		await stop();
	});
});
