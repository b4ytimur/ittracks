// The page's side of keeping pages on this device (#lib/keeping.ts): when to ask the service worker for it, and what it
// has for a day that began while the server didn't answer.
import { todayIn } from '#lib/engine/day.ts';
import { KEEP_LIST, KEEP_NOW, keptAs, type KeepList } from '#lib/keeping.ts';

const here = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller;

/** Keep the pages now. Little work when nothing changed: the server is asked for the list and no more. */
export function keepPages() {
	const sw = here();
	if (sw) sw.postMessage(KEEP_NOW);
}

/**
 * Asks at the times it matters: once the page has settled, when a new version of the app takes over (its copies start
 * empty), and as the page is left, when what was just saved would have to wait for the next visit.
 */
export function watchKeeping(settled: number): () => void {
	if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => {};
	const t = setTimeout(keepPages, settled);
	const left = () => document.visibilityState === 'hidden' && keepPages();
	navigator.serviceWorker.addEventListener('controllerchange', keepPages);
	document.addEventListener('visibilitychange', left);
	return () => {
		clearTimeout(t);
		navigator.serviceWorker.removeEventListener('controllerchange', keepPages);
		document.removeEventListener('visibilitychange', left);
	};
}

/** Whether this device has the list drawn ahead for the day it is now. */
export async function hasTodayAhead(now = new Date()): Promise<boolean> {
	try {
		const list = (await (await caches.match(KEEP_LIST))?.json()) as KeepList | undefined;
		const page = list?.pages.find((p) => p.address === '/' && p.on === todayIn(undefined, list.dayStart, now));
		return !!page && !!(await caches.match(keptAs(page)));
	} catch {
		return false;
	}
}
