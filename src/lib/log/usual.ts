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
	/** "Same as last" has something to repeat (canRepeat in src/lib/server/today.ts): when it is the pick, it can be the button. */
	canRepeat: boolean;
	/** One number to reach (glasses of water): the usual button counts a step toward it. */
	amount?: boolean;
	/** Levels are on, so Minimum can be the button. */
	levels?: boolean;
}

/**
 * What you picked, else the usual: a number to reach counts a step, and a habit with Tasks opens the log (Same as last
 * waits in ⋯). Same as last with nothing to copy opens the log, and Minimum with Levels off is the usual.
 */
export function usualWay(it: UsualOf): Usual {
	if (it.inProgress && !it.amount) return 'resume';
	const b = it.button === 'minimum' && !it.levels ? null : it.button;
	if (b === null) return it.amount ? 'step' : 'log';
	if (b === 'same') return it.canRepeat ? 'same' : 'log';
	return b;
}
