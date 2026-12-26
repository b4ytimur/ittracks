// What tends to come before a slip, from the optional context logged with each Slip.

import { dayParts, rangeAt, type DayRange } from './day.ts';

export interface SlipContext {
	count: number;
	time: string | null;
	place: string | null;
	feeling: string | null;
	withWhom: string | null;
}

export interface Trigger {
	kind: 'feeling' | 'place' | 'time' | 'with';
	label: string;
	/** Share of all slips, 0-100: one with nothing noted of this kind counts as not this. */
	percent: number;
}

/** The part of the day a slip time falls in, as words ("in the evening"), or null when it is in none of them. */
export function partOfDay(time: string, ranges: readonly DayRange[] = []): string | null {
	const part = rangeAt([...dayParts(ranges)], time);
	if (!part) return null;
	const name = part.name.trim().toLowerCase();
	return name === 'night' ? 'at night' : /^(morning|afternoon|evening)$/.test(name) ? `in the ${name}` : `during ${name}`;
}

/**
 * The most common value of each kind of context, once there are at least `min`
 * slips with that kind recorded. Counts weigh each Slip by its count. Times are read in
 * the parts of the day Settings lists (`ranges`), so the words match what the user sees there.
 */
export function topTriggers(slips: SlipContext[], { min = 3, ranges = [] }: { min?: number; ranges?: readonly DayRange[] } = {}): Trigger[] {
	const kinds: [Trigger['kind'], (s: SlipContext) => string | null][] = [
		['feeling', (s) => s.feeling],
		['place', (s) => s.place],
		['time', (s) => (s.time ? partOfDay(s.time, ranges) : null)],
		['with', (s) => s.withWhom]
	];
	const all = slips.reduce((n, s) => n + s.count, 0);
	const out: Trigger[] = [];
	for (const [kind, get] of kinds) {
		const tally = new Map<string, { label: string; n: number }>();
		let total = 0;
		for (const s of slips) {
			const v = get(s)?.trim();
			if (!v) continue;
			// A person and a place keep their capitals; a feeling reads inside a sentence.
			const key = v.toLowerCase();
			const had = tally.get(key);
			tally.set(key, { label: had?.label ?? (kind === 'place' || kind === 'with' ? v : key), n: (had?.n ?? 0) + s.count });
			total += s.count;
		}
		if (total < min) continue;
		const { label, n } = [...tally.values()].sort((a, b) => b.n - a.n)[0];
		out.push({ kind, label, percent: Math.round((n / all) * 100) });
	}
	return out.sort((a, b) => b.percent - a.percent);
}
