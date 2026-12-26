// How long someone who keeps getting it wrong has to wait. Knows nothing of what is tried: a wait after a few wrong
// tries, twice as long after each one more, up to the most.

export interface ThrottleRule {
	/** Wrong tries before the first wait. */
	free: number;
	/** The first wait and the longest one, in ms. */
	first: number;
	most: number;
}
export const PASSWORD_TRIES: ThrottleRule = { free: 5, first: 1_000, most: 15 * 60_000 };
/** Behind a proxy everyone may come from one address, so one person's typos don't keep the others out. */
export const ADDRESS_TRIES: ThrottleRule = { ...PASSWORD_TRIES, free: 20 };

/** For a passcode, which can be as short as four digits. */
export const PASSCODE_TRIES: ThrottleRule = { free: 5, first: 60_000, most: 15 * 60_000 };

/** How long the next try waits after this many wrong ones in a row, in ms; 0: not at all. */
export const waitAfter = ({ free, first, most }: ThrottleRule, wrong: number) => (wrong < free ? 0 : Math.min(most, first * 2 ** Math.min(wrong - free, 30)));

export function throttle(rule: ThrottleRule, now = () => Date.now()) {
	let wrong = 0;
	let until = 0;
	return {
		/** How long until the next try is taken, in ms; 0: now. */
		wait: () => Math.max(0, until - now()),
		/** A try starts. It counts as wrong until it has passed, so that many at once don't get in before the first is judged. */
		started() {
			wrong++;
			const wait = waitAfter(rule, wrong);
			if (wait) until = now() + wait;
		},
		passed() {
			wrong = 0;
			until = 0;
		}
	};
}
/** "in 8 seconds", "in a minute". */
export function waitWords(ms: number): string {
	const [n, unit] = ms <= 59_000 ? [Math.ceil(ms / 1000), 'second'] : [Math.ceil(ms / 60_000), 'minute'];
	return n > 1 ? `in ${n} ${unit}s` : `in a ${unit}`;
}

export type Throttle = ReturnType<typeof throttle>;

/** One for each key, such as a username. It keeps the `most` keys asked for last, and none that wasn't for `forget` ms. */
export function throttles(rule: ThrottleRule, now = () => Date.now(), { most = 10_000, forget = 24 * 3600_000 } = {}) {
	const kept = new Map<string, { of: Throttle; at: number }>();
	return (key: string): Throttle => {
		const had = kept.get(key);
		const of = had && now() - had.at < forget ? had.of : throttle(rule, now);
		// Last in the map is asked for last.
		kept.delete(key);
		kept.set(key, { of, at: now() });
		for (const [k, { at }] of kept) {
			if (kept.size <= most && now() - at < forget) break;
			kept.delete(k);
		}
		return of;
	};
}
