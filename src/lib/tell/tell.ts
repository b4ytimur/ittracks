// "Say anything": what the page sends and what comes back. What was saved and what waits for a Yes are the app's own
// words, worked out from what it stored; only `answer` is the assistant's.

/** One thing a sentence saved: a habit's day, a slip, a note, a to-do. */
export interface Row {
	name: string;
	what: string;
	/** What it corrected. */
	was?: string;
}
/** What one sentence saved, taken back with one Undo. */
export interface Saved {
	id: string;
	rows: Row[];
	undone: boolean;
	/** Why some of it couldn't be taken back. */
	kept?: string[];
}
/** One thing a card changes: what it was, and what it will be. */
export interface Line {
	name: string;
	was?: string;
	now?: string;
}
/** A change that waits for a Yes. */
export interface Card {
	id: string;
	title: string;
	lines: Line[];
	/** The word on the button that agrees. */
	yes: string;
	state: 'open' | 'yes' | 'no' | 'undone';
	/** Said under it: that something changed since, or what couldn't be taken back. */
	note?: string;
}
/** The answer to a sentence. */
export interface Told {
	/** The conversation, to go on in ("no, ninety"). */
	talk: string;
	saved: Saved | null;
	/** What this sentence asks for, and what an earlier one asked for that is still open. */
	cards: Card[];
	answer: string;
	/** What went wrong, in plain words. What was saved until then stays saved. */
	trouble: string | null;
}

/** Longer than anyone says in one go. */
export const SAY_MAX = 2000;

/** The models to choose from. `effort` is how much it thinks before it answers. */
export const MODELS = {
	'claude-haiku-5-5': { name: 'Haiku 5.5', note: 'Quick, and costs a fraction of a cent for each sentence.', effort: 'medium' },
	'claude-sonnet-5-6': { name: 'Sonnet 5.6', note: 'Slower, better with long or tangled requests, and costs a few cents for each.', effort: 'medium' }
} as const;
export type ModelId = keyof typeof MODELS;
export const DEFAULT_MODEL: ModelId = 'claude-haiku-5-5';
export const isModel = (x: unknown): x is ModelId => typeof x === 'string' && Object.hasOwn(MODELS, x);
