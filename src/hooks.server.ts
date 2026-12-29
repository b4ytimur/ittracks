import { redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { db } from '#lib/server/db/index.ts';
import { account } from '#lib/server/db/schema.ts';
import { readSession, SESSION_COOKIE, signInPath } from '#lib/server/auth.ts';
import { privacyOf, privateSet, SHOWN_COOKIE } from '#lib/server/private-lock.ts';
import { PRIVATE_SET_HEADER, SHOWN_HEADER } from '#lib/private/shown.ts';
import { actorForKey } from '#lib/server/core/tokens.ts';
import { getConfig } from '#lib/server/config.ts';
import { boot } from '#lib/server/boot.ts';
import { compressed } from '#lib/server/compress.ts';
import { cookiesFor } from '#lib/server/cookies.ts';
import { cameTo, guard, REFUSED } from '#lib/server/guard.ts';
import { needsSignIn } from '#lib/server/open.ts';
import { madeAt, WAITED } from '#lib/waited.ts';
import { ON_HEADER, STANDS_HEADER } from '#lib/keeping.ts';
import { mayAsk } from '#lib/server/keeping.ts';
import { dataStands } from '#lib/server/db/unchanged.ts';
import { userToday } from '#lib/server/today.ts';
import { LEFT_COOKIE, TURN_COOKIE, readLeft, turnOf } from '#lib/turn-cookie.ts';

// Open, check, migrate and start the jobs before the first request, so self-hosters never run
// migrations by hand. A failure stops the server with the stage it failed at.
export const init: ServerInit = async () => {
	if (!building) await boot(getConfig());
};

/** Routes the desktop app has no use for: it has one account and signs in itself. */
const PASSWORD_ONLY = ['/setup', '/login', '/logout'];
const textPage = (status: number, text: string) =>
	new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

/** A refused Host is logged once a minute per host; a server's log says how to allow it. */
const hostLogged = new Map<string, number>();
function logRefusedHost(host: string, fromEnv: boolean) {
	const last = hostLogged.get(host) ?? 0;
	if (Date.now() - last < 60_000) return;
	hostLogged.set(host, Date.now());
	console.warn(`Refused a request for host ${host}.${fromEnv ? ' If that is how you reach this server, add it to ALLOWED_HOSTS in .env.' : ''}`);
}

export const handle: Handle = async ({ event, resolve }) => {
	const cfg = getConfig();
	const asked = { method: event.request.method, header: (n: string) => event.request.headers.get(n) };
	const origin = cfg.origin ?? event.url.origin;
	const verdict = guard(asked, { origin, allowedHosts: cfg.allowedHosts, fetchSite: cfg.fetchSite });
	if (!verdict.ok) {
		if (verdict.reason === 'host') logRefusedHost(event.request.headers.get('host') ?? '', cfg.preset === 'server');
		return textPage(403, REFUSED[verdict.reason]);
	}
	cookiesFor(event.cookies, cameTo(asked, origin));
	const local = cfg.auth.mode === 'local';
	if (local && PASSWORD_ONLY.some((p) => event.url.pathname === p || event.url.pathname.startsWith(p + '/'))) return textPage(404, 'Not found');

	event.locals.account = readSession(event.cookies.get(SESSION_COOKIE));
	event.locals.madeAt = madeAt(event.request.headers.get(WAITED));
	// Examples and hints turn once per page opened (src/lib/turn.svelte.ts): a full page load counts one, unless it is a
	// reload of the page just left, which keeps its turn and its quiet; a data request (a save reloading what it shows)
	// keeps the turn, so nothing changes under the pointer.
	const opened = !event.isDataRequest && event.request.method === 'GET' && (event.request.headers.get('accept') ?? '').includes('text/html');
	const now = turnOf(Number(event.cookies.get(TURN_COOKIE)) || 0, readLeft(event.cookies.get(LEFT_COOKIE)), opened, event.url.pathname + event.url.search);
	event.locals.turn = now.turn;
	event.locals.quiet = now.quiet;
	if (opened) {
		event.cookies.set(TURN_COOKIE, String(now.turn), { path: '/', maxAge: 60 * 60 * 24 * 365, httpOnly: true, sameSite: 'lax' });
		// Read once: it says which page was just left, and this one is now.
		if (event.cookies.get(LEFT_COOKIE) !== undefined) event.cookies.delete(LEFT_COOKIE, { path: '/' });
	}
	// A quick-log link with a key (NFC tag, QR code, Shortcut) works without signing in, for
	// that one page only: the key never stands in for a login anywhere else.
	const key = event.url.searchParams.get('key');
	if (!event.locals.account && key && event.url.pathname.startsWith('/q/')) {
		const actor = actorForKey(key, 'link');
		const row = actor && db.select({ id: account.id, username: account.username }).from(account).where(eq(account.id, actor.accountId)).get();
		if (actor && row) {
			event.locals.account = row;
			event.locals.actor = actor;
		} else if (event.request.method === 'GET' && (event.request.headers.get('accept') ?? '').includes('text/html'))
			// An NFC tag or QR code with a revoked key: say so, rather than asking a stranger to sign in.
			return textPage(401, "This quick-log link's key is not valid: it may have been revoked or mistyped. Make a new key in ittracks under Settings → Other apps → Keys.");
	}
	// The desktop app's pages open only in its own window, which holds the session. API calls
	// answer for themselves (a key, or 401).
	if (local && !event.locals.account && !event.url.pathname.startsWith('/api/'))
		return textPage(401, 'ittracks runs in its own window on this computer. Open the ittracks app to see your habits. Scripts and AI assistants connect with a key from Settings → Other apps → Keys.');
	// Before any load or form action runs. What waits on a device reads this as signed out, and is sent after signing in (queue.ts).
	if (!event.locals.account && needsSignIn(event.route.id)) redirect(303, signInPath());
	// Private habits: kept from the page while locked. A quick-log link's key keeps them as the key does (core/private.ts).
	if (event.locals.actor?.source === 'link') {
		const hidden = event.locals.actor.hidden ?? new Set<string>();
		event.locals.privacy = { passcode: hidden.size > 0, all: hidden, shown: false, locked: hidden, quiet: false };
	} else if (event.locals.account) event.locals.privacy = privacyOf(event.locals.account.id, event.cookies.get(SESSION_COOKIE), event.cookies.get(SHOWN_COOKIE));
	// A device asks for a page as it will be on a day to come, to keep (server/keeping.ts). Once that day has begun it is a page like any other.
	const on = event.locals.account && event.request.method === 'GET' ? event.request.headers.get(ON_HEADER) : null;
	if (on) {
		const today = userToday(event.locals.account!.id, event.cookies.get('tz'));
		if (on !== today && !mayAsk(on, today)) return textPage(404, 'No page is drawn for that day.');
		if (on !== today) event.locals.ahead = { today, date: on };
	}
	const response = await resolve(event);
	// The key is in this page's address: don't pass it on to other sites as a referrer.
	if (event.locals.actor?.source === 'link') response.headers.set('referrer-policy', 'no-referrer');
	// Offline copies drawn while other habits were private are let go of. A key's own page says nothing of the sign-in's.
	else if (event.locals.privacy) response.headers.set(PRIVATE_SET_HEADER, privateSet(event.locals.privacy) ?? 'none');
	// Shown private habits stay on the sign-in: neither the browser's cache nor the offline copy keeps this answer.
	if (event.locals.privacy?.shown) {
		response.headers.set('cache-control', 'no-store');
		response.headers.set(SHOWN_HEADER, '1');
	}
	if (cfg.offlineCache && event.locals.account) response.headers.set(STANDS_HEADER, dataStands());
	return cfg.compress ? compressed(event.request, response) : response;
};
