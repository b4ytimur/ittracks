// Whether the server can be reached, as pages ask it. A browser's online flag only says whether the device has a
// network; the server may be asleep or its private network off, so what became of the requests counts too: after one
// that got no answer the server is taken as gone, and asked again and again until it answers. The desktop app's server
// runs on the same computer, so there it is always reachable, whatever the network. The mode comes from the server's
// config (layout data).
import { isDown, isUp, NoAnswer, whileUp } from './patience.ts';

export type Reachability = 'navigator' | 'loopback';

let mode: Reachability = 'navigator';

/** Set once from the root layout. */
export function setReachability(m: Reachability) {
	mode = m;
}

/** The server runs on this computer, so the network never matters. */
export const isLoopback = () => mode === 'loopback';

/** The last request got no answer, and none has since. */
let gone = false;
const told = new Set<(online: boolean) => void>();

/** The server doesn't answer, though the device may have a network. */
export const isGone = () => gone && mode !== 'loopback';

/** Whether a request to the server can go now. */
export const online = () => mode === 'loopback' || typeof navigator === 'undefined' || (navigator.onLine && !gone);

/** Calls `cb` when reachability changes. A server on this computer never changes. Returns the unsubscribe. */
export function subscribe(cb: (online: boolean) => void): () => void {
	if (mode === 'loopback' || typeof window === 'undefined') return () => {};
	const up = () => cb(online());
	const down = () => cb(false);
	told.add(cb);
	window.addEventListener('online', up);
	window.addEventListener('offline', down);
	return () => {
		told.delete(cb);
		window.removeEventListener('online', up);
		window.removeEventListener('offline', down);
	};
}

/** How soon a server that is gone is asked again, doubling up to the longest. */
const FIRST_MS = 1_000;
const LONGEST_MS = 30_000;
let wait = FIRST_MS;
let timer: ReturnType<typeof setTimeout> | undefined;
let looking = false;

/** Ask a server that is gone once more. Not while the page is hidden: coming back to it asks at once. */
async function look() {
	clearTimeout(timer);
	if (!gone || looking || document.visibilityState !== 'visible') return;
	looking = true;
	const up = await isUp();
	looking = false;
	if (up) return heard(true);
	timer = setTimeout(look, wait);
	wait = Math.min(wait * 2, LONGEST_MS);
}

/** What became of a request: an answer of any kind, or none. */
export function heard(answered: boolean) {
	if (mode === 'loopback' || typeof window === 'undefined' || gone === !answered) return;
	gone = !answered;
	clearTimeout(timer);
	if (gone) {
		wait = FIRST_MS;
		timer = setTimeout(look, wait);
		document.addEventListener('visibilitychange', look);
		window.addEventListener('online', look);
	} else {
		document.removeEventListener('visibilitychange', look);
		window.removeEventListener('online', look);
	}
	for (const cb of told) cb(online());
}

/** Ask now whether the server answers, and keep what it says. */
export async function reach(): Promise<boolean> {
	const up = mode === 'loopback' || (await isUp());
	heard(up);
	return up;
}

/**
 * fetch, given up on once the server stops answering: it then fails as a dropped connection does (a TypeError), also
 * where a proxy answers for a server that is down.
 */
export async function ask(input: string, init: RequestInit = {}): Promise<Response> {
	if (mode === 'loopback') return fetch(input, init);
	const c = new AbortController();
	try {
		const res = await whileUp(fetch(input, { ...init, signal: c.signal }));
		if (isDown(res.status)) throw new NoAnswer(`The server is down (${res.status}).`);
		heard(true);
		return res;
	} catch (e) {
		c.abort();
		if (e instanceof TypeError) heard(false);
		throw e;
	}
}
