// The cookies the turn is read from (src/lib/turn.svelte.ts). The server counts full page loads in TURN_COOKIE. A reload
// is the same visit, not another page opened: as a page is left, the browser writes LEFT_COOKIE, where it was, the turn it
// showed and whether a Got it had quieted its hints, and a load of the same address picks those up, so a reload shows
// the same words and examples and no hint that wasn't there.

export const TURN_COOKIE = 'itt_turn';
export const LEFT_COOKIE = 'itt_left';

/** The page just left: its address (path and query), its turn, and whether its hints were quiet. */
export interface Left {
	at: string;
	turn: number;
	quiet: boolean;
}

/** What the browser writes into LEFT_COOKIE. */
export const leftValue = (l: Left): string => encodeURIComponent(JSON.stringify(l));

/** LEFT_COOKIE as the server reads it (already decoded), or nothing when it is missing or malformed. */
export function readLeft(raw: string | undefined): Left | null {
	try {
		const l = JSON.parse(raw ?? '');
		return l && typeof l.at === 'string' && Number.isInteger(l.turn) && l.turn >= 0 ? { at: l.at, turn: l.turn % 1_000_000, quiet: l.quiet === true } : null;
	} catch {
		return null;
	}
}

/**
 * The turn of a request, and whether its page's hints are quiet. A data request keeps the count. A page opened is the
 * next turn after what was shown last, unless it is the page just left (a reload): that one keeps its turn and its quiet.
 */
export function turnOf(counted: number, left: Left | null, opened: boolean, at: string): { turn: number; quiet: boolean } {
	if (!opened) return { turn: counted, quiet: false };
	if (left && left.at === at) return { turn: left.turn, quiet: left.quiet };
	return { turn: (Math.max(counted, left?.turn ?? 0) + 1) % 1_000_000, quiet: false };
}
