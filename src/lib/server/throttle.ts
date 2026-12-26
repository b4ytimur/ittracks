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

export function throttle({ free, first, most }: ThrottleRule, now = () => Date.now()) {
	let wrong = 0;
	let until = 0;
	return {
		/** How long until the next try is taken, in ms; 0: now. */
		wait: () => Math.max(0, until - now()),
		/** A try starts. It counts as wrong until it has passed, so that many at once don't get in before the first is judged. */
		started() {
			wrong++;
			if (wrong >= free) until = now() + Math.min(most, first * 2 ** Math.min(wrong - free, 30));
		},
		passed() {
			wrong = 0;
			until = 0;
		}
	};
}
