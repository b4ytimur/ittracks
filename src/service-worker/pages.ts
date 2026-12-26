// Which requests are pages, which pages keep a copy on this device, and under what address. No service worker in here, so
// it can be tested.
import { COPY } from '#lib/copy.ts';
import { dayIsOver } from '#lib/fresh.ts';

/**
 * Pages worth keeping a copy of for offline use. Never a quick log's: its address can hold a key, and a copy of its answer
 * would say again that it logged while the server got nothing.
 */
export const keepsCopy = (path: string) => path === '/' || path.startsWith('/log/') || path.startsWith('/habits') || path.startsWith('/history');

/** The copies a save from this page may have made old: its own and Today's. A quick log's says on Today itself what it did. */
export const staleAfter = (path: string) => (path.startsWith('/q/') || isFile(path) ? [] : [...new Set([path, '/'])].filter(keepsCopy));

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
