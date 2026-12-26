// A save that waited on a device says for how long, by that device's own clock (src/lib/queue.ts sends it with every
// one that waited). The server counts back from its own clock, so a phone whose clock is wrong is still right about it.

export const WAITED = 'x-ittracks-waited';

/** How long it waited, as it is sent. */
export const waitedSince = (at: number, now = Date.now()): string => String(Math.max(0, Math.round(now - at)));

/** When it was made, by this clock (ms). Nothing for one that comes straight from its page. */
export function madeAt(waited: string | null, now = Date.now()): number | undefined {
	return waited !== null && /^\d{1,13}$/.test(waited) ? now - Number(waited) : undefined;
}
