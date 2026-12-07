// The shapes the hint files share (src/lib/hints.ts).

/** A hint id → its wordings: two to four ways of saying one thing, one line each. */
export type HintPool = Record<string, readonly string[]>;

/** One step of a tour: its wordings, and where it can take you. */
export interface TourStep {
	lines: readonly string[];
	/** A way to try it now, from this step. */
	go?: { href: string; label: string };
}

/** A tour id → its title and its steps, three to five. */
export type TourPool = Record<string, { title: string; steps: readonly TourStep[] }>;
