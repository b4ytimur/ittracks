// Pauses and vacations: paused days are not due and never count as misses.
import type { ISODate } from './dates';

export interface Pause {
	/** null pauses every habit. */
	habitId: string | null;
	start: ISODate;
	end: ISODate;
}

/** The pause covering a habit on a date, if any: of several, the one that ends last. */
export function pauseOn(pauses: Pause[], habitId: string, date: ISODate): Pause | null {
	let last: Pause | null = null;
	for (const p of pauses) if ((p.habitId === null || p.habitId === habitId) && p.start <= date && date <= p.end && (!last || p.end > last.end)) last = p;
	return last;
}

/** Is a date paused for this habit? */
export const isPaused = (pauses: Pause[], habitId: string, date: ISODate) => !!pauseOn(pauses, habitId, date);
