// What a test of the held + writes down of each try, and what it comes to. Kept in this browser only.

export interface Try {
	at: number;
	/** From the finger coming down, in ms: until the browser gave the microphone, and until the first sound came through. */
	opened: number | null;
	heard: number | null;
	/** What the browser said before: whether it would ask. */
	may: 'granted' | 'prompt' | 'denied' | 'unknown';
	/** The first try since the app was opened, and how many pages were opened since the try before. */
	first: boolean;
	moved: number;
	/** The microphone was still open from the try before. */
	warm: boolean;
	/** Opened with the phone's own sound taken out (ears.ts, Way). */
	echo: boolean;
	/** The phone took the finger from the button. */
	taken: boolean;
	/** Why it didn't hear anything. */
	failed?: string;
}

/** How many are kept. */
export const KEPT = 60;
/** Nobody reads a question and answers it faster than this, and no microphone seen so far takes as long to open. */
export const ASKED_MS = 1500;

/** Whether the phone put its own question in between. No browser says so: it said it would ask, or it took as long as an answer does. */
export const asked = (t: Pick<Try, 'may' | 'opened' | 'warm'>): boolean => !t.warm && (t.may === 'prompt' || (t.opened ?? 0) >= ASKED_MS);

export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export interface Waits {
	n: number;
	mid: number;
	low: number;
	high: number;
}
function waits(ms: number[]): Waits | null {
	if (!ms.length) return null;
	const s = [...ms].sort((a, b) => a - b);
	const half = s.length >> 1;
	return { n: s.length, mid: s.length % 2 ? s[half] : (s[half - 1] + s[half]) / 2, low: s[0], high: s[s.length - 1] };
}

/** What the tries come to. The waits leave out those that were asked first (they measure the person) and those still open from before. */
export function sum(tries: Try[]) {
	const timed = tries.filter((t) => t.heard !== null && !asked(t) && !t.warm);
	const of = (l: Try[]) => waits(l.map((t) => t.heard!));
	const q = tries.filter(asked);
	return {
		n: tries.length,
		wait: of(timed),
		echo: of(timed.filter((t) => t.echo)),
		plain: of(timed.filter((t) => !t.echo)),
		/** How often it was asked: on the first try after opening the app, after going to another page, and with neither to explain it. */
		asked: { n: q.length, first: q.filter((t) => t.first).length, moved: q.filter((t) => !t.first && t.moved > 0).length, else: q.filter((t) => !t.first && !t.moved).length },
		failed: tries.filter((t) => t.failed).length
	};
}

/** One try in words. */
export function tryWords(t: Try): string {
	return [
		t.failed ?? (t.heard === null ? 'let go before it heard anything' : t.warm ? 'still open, no wait' : seconds(t.heard)),
		asked(t) ? 'the phone asked' : '',
		t.first ? 'first since the app was opened' : t.moved ? `after ${t.moved === 1 ? 'another page' : `${t.moved} other pages`}` : '',
		t.warm ? '' : t.echo ? '' : 'without echo removal'
	]
		.filter(Boolean)
		.join(', ');
}
