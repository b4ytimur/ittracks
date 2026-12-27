// Hints stand beside their thing, one at a time, and are gone for good when it is done or "Got it" is pressed.
// Each says the same thing in a few ways, and the one shown turns between visits, as examples do
// (src/lib/turn.svelte.ts); {kind} holes are filled from src/lib/examples.ts, so no hint carries one fixed value.
// A tour is a few hints in a row, for a page that is new to someone (Tour.svelte). Both are kept in one list of
// what a person is done with (settings.hints); Settings › Hints brings them all back, or turns them off ('*').
// Each screen keeps its own in src/lib/hints/<screen>.ts.
import { fill, pick } from './examples';
import { HABIT_HINTS, HABIT_TOURS } from './hints/habit';
import { LOG_HINTS, LOG_TOURS } from './hints/log';
import { PHONE_HINTS } from './hints/phone';
import { SETTINGS_HINTS, SETTINGS_TOURS } from './hints/settings';
import { START_HINTS, START_TOURS } from './hints/start';
import { STATS_HINTS, STATS_TOURS } from './hints/stats';
import { TASK_HINTS, TASK_TOURS } from './hints/task';
import { VIEWS_HINTS, VIEWS_TOURS } from './hints/views';
import type { HintPool, TourPool } from './hints/types';

const TODAY_HINTS = {
	done: [
		'Press a row’s button once it is done; Undo takes its place, and ⋯ skips it or opens the full log.',
		'Log a habit with the button on its row, and skip the day from the ⋯ beside it.',
		'Use the button on a habit’s row once it is done; ⋯ skips the day, and the name opens the habit.'
	],
	// A past day opens to look at; logging there depends on Settings › Logging past days, so no wording promises it.
	days: ['Press a day to go to it.', 'Press a day tile to see how it went.', 'Open a past day by pressing its tile.']
} as const satisfies HintPool;

export const HINTS = { ...TODAY_HINTS, ...HABIT_HINTS, ...TASK_HINTS, ...LOG_HINTS, ...VIEWS_HINTS, ...SETTINGS_HINTS, ...STATS_HINTS, ...START_HINTS, ...PHONE_HINTS } as const satisfies HintPool;
export type HintId = keyof typeof HINTS;

export const TOURS = { ...HABIT_TOURS, ...TASK_TOURS, ...LOG_TOURS, ...VIEWS_TOURS, ...SETTINGS_TOURS, ...STATS_TOURS, ...START_TOURS } as const satisfies TourPool;
export type TourId = keyof typeof TOURS;

/** Every hint is retired: the switch in Settings. */
export const HINTS_OFF = '*';

/** The one to show now: the first that isn't retired and whose thing is on the page. */
export function hintNow<T extends string>(seen: readonly string[], here: T[]): T | null {
	if (seen.includes(HINTS_OFF)) return null;
	return here.find((h) => !seen.includes(h)) ?? null;
}

/** The words of a hint at this turn, its holes filled. */
export const hintText = (id: HintId, turn: number): string => fill(pick(HINTS[id] as readonly string[], turn, id), turn, id);

/** The words of a tour's step at this turn. */
export const tourText = (id: TourId, step: number, turn: number): string => {
	const lines = (TOURS[id] as TourPool[string]).steps[step]?.lines ?? [''];
	return fill(pick(lines, turn, `${id}:${step}`), turn, id);
};

/** How many hints and tours there are, and how many of them are done with. */
export function hintCount(seen: readonly string[]): { all: number; retired: number; off: boolean } {
	const ids = [...Object.keys(HINTS), ...Object.keys(TOURS)];
	return { all: ids.length, retired: ids.filter((id) => seen.includes(id)).length, off: seen.includes(HINTS_OFF) };
}
