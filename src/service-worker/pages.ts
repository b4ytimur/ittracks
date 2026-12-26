// Which requests are pages, which pages keep a copy on this device, and under what address. No service worker in here, so
// it can be tested.
import { COPY } from '#lib/copy.ts';

/** Pages worth keeping a copy of for offline use. */
export const keepsCopy = (path: string) => path === '/' || path.startsWith('/log/') || path.startsWith('/q/') || path.startsWith('/habits') || path.startsWith('/history');

/** Whose copies are drawn anew after a change: not a quick log's, whose address may log something when it is opened. */
export const renews = (path: string) => keepsCopy(path) && !path.startsWith('/q/');
/** The copies a save from this page may have made old: its own and Today's. */
export const staleAfter = (path: string) => (path.startsWith('/q/') || isFile(path) ? [] : [...new Set([path, '/'])].filter(renews));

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
