// Pauses and vacations: paused days are not due and never count as misses.
import { addDays, type ISODate } from './dates';

export interface Pause {
	/** null pauses every habit. */
	habitId: string | null;
	start: ISODate;
	end: ISODate;
}

/** Days a habit was in the archive, inclusive; `until` is null while it is there. */
export interface Away {
	from: ISODate;
	until: ISODate | null;
}

/** It goes into the archive: from today on nothing is due. */
export const goneFrom = (away: Away[] | null, today: ISODate): Away[] => [...(away ?? []), { from: today, until: null }];

/** It comes back: due again from today on. */
export const backFrom = (away: Away[] | null, today: ISODate): Away[] | null => {
	const days = (away ?? []).map((a) => ({ from: a.from, until: a.until ?? addDays(today, -1) })).filter((a) => a.from <= a.until);
	return days.length ? days : null;
};

/**
 * With `days` that turned out to count for nothing, as if it was in the archive on them: those in a row, with none of
 * the days it has something on (`its`) between them, are one stay.
 */
export function awayOnToo(away: Away[] | null, days: ISODate[], its: ISODate[]): Away[] | null {
	const [all, had] = [[...days].sort(), [...its].sort()];
	const stays: Away[] = [];
	for (const d of all) {
		const last = stays.at(-1);
		if (last && !had.some((x) => x > last.until! && x < d)) last.until = d;
		else stays.push({ from: d, until: d });
	}
	return stays.length ? [...(away ?? []), ...stays].sort((a, b) => a.from.localeCompare(b.from)) : away;
}

/** The same days as pauses, which is what they come down to. */
export const awayAsPauses = (habitId: string, away: Away[] | null): Pause[] => (away ?? []).map((a) => ({ habitId, start: a.from, end: a.until ?? '9999-12-31' }));

/** The pause covering a habit on a date, if any: of several, the one that ends last. */
export function pauseOn(pauses: Pause[], habitId: string, date: ISODate): Pause | null {
	let last: Pause | null = null;
	for (const p of pauses) if ((p.habitId === null || p.habitId === habitId) && p.start <= date && date <= p.end && (!last || p.end > last.end)) last = p;
	return last;
}

/** Is a date paused for this habit? */
export const isPaused = (pauses: Pause[], habitId: string, date: ISODate) => !!pauseOn(pauses, habitId, date);
