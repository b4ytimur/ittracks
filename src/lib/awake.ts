// A screen that stays on for as long as something is followed on it (a round of focus, a log that leads through its sets).

/** Keep it on until the function given back is called. Where the browser can't, or won't, it sleeps as usual. */
export function keepAwake(): () => void {
	if (!('wakeLock' in navigator)) return () => {};
	let lock: WakeLockSentinel | null = null;
	let done = false;
	const ask = async () => {
		if (done || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
		try {
			lock = await navigator.wakeLock.request('screen');
			if (done) void lock.release();
		} catch {
			/* refused (low battery, a setting): the screen sleeps as usual */
		}
	};
	void ask();
	// The browser lets it go while the page is hidden: asked again when it shows.
	const again = () => void ask();
	document.addEventListener('visibilitychange', again);
	return () => {
		done = true;
		document.removeEventListener('visibilitychange', again);
		void lock?.release().catch(() => {});
	};
}
