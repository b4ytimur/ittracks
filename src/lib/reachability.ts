// Whether the server can be reached, as pages ask it. A browser's online flag says whether the
// computer has a network; the desktop app's server runs on the same computer, so there it is always
// reachable, whatever the network. The mode comes from the server's config (layout data).

export type Reachability = 'navigator' | 'loopback';

let mode: Reachability = 'navigator';

/** Set once from the root layout. */
export function setReachability(m: Reachability) {
	mode = m;
}

/** The server runs on this computer, so the network never matters. */
export const isLoopback = () => mode === 'loopback';

/** Whether a request to the server can go now. */
export const online = () => mode === 'loopback' || typeof navigator === 'undefined' || navigator.onLine;

/** Calls `cb` when reachability changes. A server on this computer never changes. Returns the unsubscribe. */
export function subscribe(cb: (online: boolean) => void): () => void {
	if (mode === 'loopback' || typeof window === 'undefined') return () => {};
	const up = () => cb(true);
	const down = () => cb(false);
	window.addEventListener('online', up);
	window.addEventListener('offline', down);
	return () => {
		window.removeEventListener('online', up);
		window.removeEventListener('offline', down);
	};
}
