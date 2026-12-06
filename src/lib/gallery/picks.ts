// A few ready-made habits an empty Today offers to add in one press, as they come: small daily ones that ask little,
// spread over moving, learning, rest and home, with no one body, diet or vice. Three show at a time and turn between
// visits. Their names are the templates' own (gallery.test.ts checks), so Today needn't load every file.

export const FIRST_PICKS = [
	{ slug: 'daily-walk', name: 'Daily walk' },
	{ slug: 'reading', name: 'Reading' },
	{ slug: 'gratitude', name: 'Gratitude' },
	{ slug: 'stretching', name: 'Stretching' },
	{ slug: 'journaling', name: 'Journaling' },
	{ slug: 'drink-water', name: 'Drink water' },
	{ slug: 'sleep-on-time', name: 'Sleep by a set time' },
	{ slug: 'instrument-practice', name: 'Instrument practice' }
] as const;

/** The `count` picks to show at this turn, in a row from where the turn lands. */
export function picksAt(turn: number, count = 3) {
	const n = FIRST_PICKS.length;
	const first = ((Math.trunc(turn) % n) + n) % n;
	return Array.from({ length: Math.min(count, n) }, (_, i) => FIRST_PICKS[(first + i) % n]);
}
