// Caches the app's built files so it starts fast and installs as an app, and keeps a copy
// of the pages you open so Today and your logs still open with no signal. Pages always
// come from the server first; the copy is used when the network fails or the server doesn't
// answer (#lib/patience.ts), and for Today as the app is opened, when the server takes more than
// a moment. A page drawn with private habits shown is never copied.
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self as sw } from '$app/service-worker';
import { isDown, isUp, NoAnswer, whileUp } from '#lib/patience.ts';
import { DAY_HEADER } from '#lib/copy.ts';
import { PRIVATE_SET_HEADER, SHOWN_HEADER } from '#lib/private/shown.ts';
import { awayPage } from './away.ts';
import { addressOf, asCopy, DATA, isFile, isOpening, keepsCopy, opensAtOnce, pageOf, staleAfter } from './pages.ts';

const CACHE = `ittracks-${version}`;
/** The pages' copies, by version: a page needs the files of the version it was drawn by, and an update replaces those. */
const PAGES = `ittracks-pages-${version}`;
/** The built files and the static ones, as addresses (the app has no base path). */
const ASSETS = [...immutable, ...assets].map((f) => `/${f.path}`);

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((c) => c.addAll(ASSETS))
			// Today comes with the version, so it opens with no signal also right after an update. Signed out there is none.
			.then(() => refresh('/'))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== PAGES).map((k) => caches.delete(k))))
			.then(() => sw.clients.claim())
	);
});

/** Counts who is signed in here: a page asked for before signing out is never kept after it. */
let signIn = 0;

/** Which habits were private at the server's last answer (its mark, #lib/private/shown.ts); null before the first. */
let privateSet: string | null = null;
/**
 * Let go of the copies drawn while other habits were private: a habit made private since, here or on another device, may
 * stand in one with its name. Today's is drawn anew.
 */
async function follow(res: Response) {
	const now = res.headers.get(PRIVATE_SET_HEADER);
	if (!now || now === privateSet) return;
	privateSet = now;
	const pages = await caches.open(PAGES);
	const dropped = await Promise.all((await pages.keys()).map(async (k) => (await pages.match(k))?.headers.get(PRIVATE_SET_HEADER) !== now && pages.delete(k)));
	if (dropped.some(Boolean)) void renew('/');
}

/**
 * Keep a page as the server just drew it, marked as a copy, so once opened it reads anew when it can (#lib/fresh.ts).
 * One drawn with private habits shown never is: only what anyone at the screen may see.
 */
async function keep(address: string, res: Response, asked: number) {
	await follow(res);
	if (!res.ok || res.redirected || res.type !== 'basic' || res.headers.has(SHOWN_HEADER)) return;
	const html = asCopy(await res.text());
	const headers = new Headers(res.headers);
	// The words as they are now: neither the length nor the packing they were sent in.
	headers.delete('content-length');
	headers.delete('content-encoding');
	const pages = await caches.open(PAGES);
	if (asked === signIn) await pages.put(address, new Response(html, { status: res.status, headers }));
}
/** Draw a page's copy anew. Not asked for as a page someone opens (accept), so it takes no turn of the hints (hooks.server.ts). */
function refresh(address: string) {
	const asked = signIn;
	return fetch(address, { headers: { accept: 'application/xhtml+xml' } }).then((res) => keep(address, res, asked)).catch(() => undefined);
}

/**
 * Moving around the app and saving get a page's data, never the page, so its copy would stay as it was when the app was
 * opened, and show what is done as still to do. So copies are drawn anew a moment after, once for several changes.
 */
const renewing = new Set<string>();
async function renew(address: string) {
	if (renewing.has(address)) return;
	renewing.add(address);
	await new Promise((r) => setTimeout(r, 2000));
	renewing.delete(address);
	await refresh(address);
}

/**
 * The server gave no answer last time: the next request is checked at once and for less long, as opening a page the app
 * can't get takes three requests, which each wait in turn.
 */
let gone = false;
const AGAIN_MS = 1000;

/** From the server, as long as it answers. A proxy's answer for a server that is down is none. */
async function fromServer(request: Request, soon: Parameters<typeof whileUp>[1] = {}): Promise<Response> {
	try {
		const res = await whileUp(fetch(request), gone ? { first: 0, up: () => isUp(AGAIN_MS) } : soon);
		if (isDown(res.status)) throw new NoAnswer(`The server is down (${res.status}).`);
		gone = false;
		return res;
	} catch (e) {
		gone = true;
		throw e;
	}
}

/** How long the server gets, as the app is opened, before it opens on this device's copy of Today. */
const AT_ONCE_MS = 250;
/** When a quick link was last opened (isOpening). */
let linked = 0;

async function openPage(event: FetchEvent, url: URL): Promise<Response> {
	const { request } = event;
	const address = addressOf(url.pathname, url.searchParams);
	const asked = signIn;
	const opening = isOpening(request, url, Date.now() - linked);
	if (url.pathname.startsWith('/q/')) linked = Date.now();
	const copy = keepsCopy(url.pathname) ? await caches.open(PAGES).then((c) => c.match(address)) : undefined;
	// With a copy at hand there is less to lose: it reads anew by itself if the server answers after all.
	const answer = fromServer(request, copy && { first: 1000, up: () => isUp(1500) }).then((res) => {
		event.waitUntil(keepsCopy(url.pathname) ? keep(address, res.clone(), asked) : follow(res));
		return res;
	});
	// A phone's way to the server can take a second to wake, and the app is opened many times a day: past a moment it
	// opens on what it last showed. The answer still comes, as the next copy.
	if (copy && opening && opensAtOnce(copy.headers.get(DAY_HEADER))) {
		event.waitUntil(answer.catch(() => undefined));
		return Promise.race([answer.catch(() => copy), new Promise<Response>((r) => setTimeout(r, AT_ONCE_MS, copy))]);
	}
	return answer.catch(() => copy ?? awayPage());
}

/** A page's data. With no answer it fails, and the app opens the page itself instead, which has a copy or says why not. */
async function getData(event: FetchEvent, url: URL): Promise<Response> {
	const path = pageOf(url.pathname);
	try {
		const res = await fromServer(event.request);
		event.waitUntil(follow(res));
		if (res.ok && keepsCopy(path)) event.waitUntil(renew(addressOf(path, url.searchParams)));
		return res;
	} catch {
		return Response.error();
	}
}

sw.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	if (url.origin !== sw.location.origin) return;
	// Signing out (or in as someone else) forgets the saved pages.
	if (url.pathname === '/logout' || url.pathname === '/login') {
		signIn++;
		event.waitUntil(caches.delete(PAGES));
	}
	// Something was saved from a page: its copy and Today's may say otherwise now.
	else if (event.request.method === 'POST') event.waitUntil(Promise.all(staleAfter(url.pathname).map(renew)));
	if (event.request.method !== 'GET') return;
	if (ASSETS.includes(url.pathname)) event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(event.request)));
	else if (url.pathname.endsWith(DATA)) event.respondWith(getData(event, url));
	else if (event.request.mode === 'navigate' && !isFile(url.pathname)) event.respondWith(openPage(event, url));
});

// Reminders pushed by the server at a Habit's cue time.
sw.addEventListener('push', (event) => {
	let msg = {
		title: 'ittracks',
		body: '',
		url: '/',
		tag: undefined as string | undefined,
		occurrenceId: undefined as string | undefined,
		actions: [] as { action: string; title: string }[]
	};
	try {
		msg = { ...msg, ...(event.data?.json() ?? {}) };
	} catch {
		msg.body = event.data?.text() ?? '';
	}
	event.waitUntil(
		sw.registration.showNotification(msg.title, {
			body: msg.body,
			tag: msg.tag,
			// Yesterday's reminder of the habit, still in the list, gives way to today's: with a sound, as a new one.
			renotify: !!msg.tag,
			icon: '/icon-192.png',
			badge: '/icon-192.png',
			data: { url: msg.url, occurrenceId: msg.occurrenceId },
			// Buttons: Done, Minimum, Snooze. Not every platform shows them.
			...(msg.occurrenceId && msg.actions.length ? { actions: msg.actions } : {})
		} as NotificationOptions)
	);
});

function openApp(url: string) {
	return sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
		const open = windows.find((w) => new URL(w.url).origin === sw.location.origin);
		if (open) return open.focus().then((w) => w.navigate(url));
		return sw.clients.openWindow(url);
	});
}

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const data = (event.notification.data ?? {}) as { url?: string; occurrenceId?: string };
	const url = data.url ?? '/';
	if (event.action && data.occurrenceId) {
		// Act without opening the app; open it only if that fails.
		event.waitUntil(
			whileUp(
				fetch(`/api/occurrence/${data.occurrenceId}`, {
					method: 'POST',
					credentials: 'same-origin',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ action: event.action })
				})
			)
				.then(async (res) => {
					if (res.ok) return;
					// The server may name a better page, such as the quick log for a required field.
					const body = (await res.json().catch(() => null)) as { open?: string } | null;
					return openApp(body?.open ?? url);
				})
				.catch(() => openApp(url))
		);
		return;
	}
	event.waitUntil(openApp(url));
});
