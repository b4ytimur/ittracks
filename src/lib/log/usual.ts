// The usual way to log a habit that has Tasks: the one control Today and a past day's page show
// on its row. Both pages ask this, so they can't drift apart. Pure, so the tests share the rule.

/** What a habit can pick for Today's button; none picked is the usual (see usualWay). */
export const LOG_BUTTONS = ['same', 'log', 'minimum', 'target'] as const;
export type LogButton = (typeof LOG_BUTTONS)[number];

/** Today's button, by what it does: count a step, log a level in one tap, copy the last log, or open the log. */
export type Usual = 'resume' | 'step' | 'target' | 'minimum' | 'same' | 'log';

export interface UsualOf {
	/** Started on the log screen and saved, not finished yet. */
	inProgress?: boolean;
	/** The habit's own pick; null is the usual. */
	button: LogButton | null;
	/** "Same as last" has something to repeat (canRepeat in src/lib/server/today.ts). */
	canRepeat: boolean;
	/** One number to reach (glasses of water): the usual button counts a step toward it. */
	amount?: boolean;
	/** Levels are on, so Minimum can be the button. */
	levels?: boolean;
}

/**
 * What you picked comes before a guess from history. With nothing picked: a number to reach counts a step, and a habit
 * with Tasks copies its last log, or opens the log before there is one. Same as last with nothing to copy opens the log
 * too, and Minimum with Levels off is the usual.
 */
export function usualWay(it: UsualOf): Usual {
	if (it.inProgress && !it.amount) return 'resume';
	const b = it.button === 'minimum' && !it.levels ? null : it.button;
	if (b === 'target' || b === 'minimum' || b === 'log') return b;
	if (b === null && it.amount) return 'step';
	return it.canRepeat ? 'same' : 'log';
}
