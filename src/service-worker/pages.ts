// Which requests are pages, which pages keep a copy on this device, and under what address. No service worker in here, so
// it can be tested.
import { COPY } from '#lib/copy.ts';
import { todayIn } from '#lib/engine/day.ts';
import { dayIsOver } from '#lib/fresh.ts';
import { KEPT_HEADER, keptAs, STANDS_HEADER, type KeepList, type KeptPage } from '#lib/keeping.ts';

/**
 * Pages that keep no copy. A quick log's address can hold a key, and a copy of its answer would say again that it logged
 * while the server got nothing. Signing in and the passcode are nothing without the server.
 */
const NO_COPY = ['/q/', '/login', '/logout', '/setup', '/private'];
/** Pages worth keeping a copy of for offline use: all the others, once opened or once the server names them (#lib/keeping.ts). */
export const keepsCopy = (path: string) => !isFile(path) && !NO_COPY.some((p) => path.startsWith(p));

/** The copies a save from this page may have made old: its own and Today's. A quick log's says on Today itself what it did. */
export const staleAfter = (path: string) => (keepsCopy(path) ? [...new Set([path, '/'])] : []);

/** What a page asks its data with as you move around the app, after its address. */
export const DATA = '/__data.json';
/** The page a data address belongs to. */
export const pageOf = (path: string) => path.slice(0, -DATA.length) || '/';
/** Not pages: answers for programs, and files to download, which some browsers don't take from a service worker. */
export const isFile = (path: string) => path.startsWith('/api/') || path.endsWith('/export') || /\.\w+$/.test(path);

/** A page's address as its copy is kept: without what only says how it was reached. */
export function addressOf(path: string, search: URLSearchParams) {
	const rest = new URLSearchParams([...search].filter(([k]) => !k.startsWith('x-sveltekit-') && !k.startsWith('/') && k !== 'finished'));
	return path + (rest.size ? `?${rest}` : '');
}

/** A page's HTML as a copy says it is one. */
export const asCopy = (html: string) => html.replace('<html', `<html ${COPY}`);

/**
 * Whether the app may open on this copy at once, by what the server said with it (DAY_HEADER): Today's, while the day it
 * lists lasts. After that its Done would count for yesterday, so the server is waited for as on any page.
 */
export function opensAtOnce(said: string | null, now?: Date): boolean {
	const [, day, dayStart] = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d)$/.exec(said ?? '') ?? [];
	return !!day && !dayIsOver(day, dayStart, now);
}

/** What a quick link did is said on the next page, once and within this time (server/flash.ts): that page comes from the server. */
export const SAID_MS = 60_000;

/** The app being opened (its icon, a bookmark, a typed address): not from another page, no reload, nor Today with something to say. */
export const isOpening = (r: Pick<Request, 'referrer' | 'cache'>, url: URL, sinceLink: number) =>
	(!r.referrer || r.referrer === 'about:client') && r.cache !== 'reload' && r.cache !== 'no-cache' && !url.search && sinceLink > SAID_MS;

/** What a kept copy says of itself, from its headers; null for a page there is no copy of. */
export interface Copy {
	/** What the data stood at when it was drawn (STANDS_HEADER). */
	stands: string | null;
	/** When, by this device's clock (ms). */
	at: number;
}
export const copyFrom = (h: Headers): Copy => ({ stands: h.get(STANDS_HEADER), at: Number(h.get(KEPT_HEADER)) || 0 });

/** Whether a page the server names is to be drawn (anew): there is no copy, or something changed since and it is old enough, or the plan it is drawn by did (`replanned`). */
export const isDueAgain = (page: KeptPage, copy: Copy | null, stands: string, { replanned = false, now = Date.now() } = {}): boolean =>
	!copy || (copy.stands !== stands && ((replanned && !!page.plan) || now - copy.at >= page.every));

/**
 * Today's address among the copies. The day may have changed since the server last answered: then it is the list drawn
 * ahead for the day it is now, by this device's clock, or the last one before it.
 */
export function todaysCopy(list: Pick<KeepList, 'dayStart' | 'pages'> | null, today: Copy | null, now = new Date()): string {
	if (!list) return '/';
	const dayAt = (t: Date) => todayIn(undefined, list.dayStart, t);
	const [date, drawn] = [dayAt(now), today ? dayAt(new Date(today.at)) : ''];
	const ahead = list.pages.filter((p) => p.address === '/' && p.on && p.on > drawn && p.on <= date).at(-1);
	return ahead ? keptAs(ahead) : '/';
}

/** Saves that leave the plan as it is, besides Today's own: logs and notes, hints told, reminders switched on, Stats, the passcode. */
const NOT_THE_PLAN = ['/log/', '/q/', '/journal', '/private', '/api/focus', '/api/occurrence/', '/api/tell', '/api/hear', '/api/push', '/api/stats', '/api/keys'];
/** Sent often, and nothing is saved by it: no copy is older for it. */
export const savesNothing = (path: string) => path === '/api/hear';
/** Any other save may have changed the plan, which the days ahead are drawn by. */
export const changesPlan = (path: string) => path !== '/' && !NOT_THE_PLAN.some((p) => path.startsWith(p));

/** How many copies stay beside those the server names now: pages someone opened, and the logs of the days before. */
export const REST_MOST = 100;
/** The copies to let go of: a day ahead the server names no more, and of the rest those kept longest ago. `kept`: every copy's address, oldest first. */
export function notNeeded(kept: string[], pages: KeptPage[]): string[] {
	const now = new Set(['/', ...pages.map(keptAs)]);
	const over = (a: string) => a.startsWith('/?on=');
	const rest = kept.filter((a) => !now.has(a));
	const others = rest.filter((a) => !over(a));
	return [...rest.filter(over), ...others.slice(0, Math.max(0, others.length - REST_MOST))];
}
