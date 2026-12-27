// What reads a sentence and picks the actions, as this app sees it. Which service that is, and how it is called, is the
// adapter's own business (claude.ts): another one is another file with this interface, and tests bring a scripted one.
// It only ever proposes. What is saved, and what has to be asked first, is decided in gate.ts, whatever it says.

export interface Tool {
	name: string;
	description: string;
	/** JSON Schema of an object. */
	input: Record<string, unknown>;
}
export interface Call {
	id: string;
	name: string;
	input: unknown;
}
export interface Result {
	id: string;
	text: string;
	failed?: boolean;
}
/** What it wants next: more from the tools, or nothing, and then `text` is what it says. */
export interface Step {
	calls: Call[];
	text: string;
}

/** One conversation: it remembers what was said in it. */
export interface Mind {
	hear(text: string, signal: AbortSignal): Promise<Step>;
	results(results: Result[], signal: AbortSignal): Promise<Step>;
}
export interface Brain {
	start(rules: string, tools: Tool[]): Mind;
}

/** Why it gave no answer, each with what the person is told. */
export const TROUBLE = {
	key: 'Anthropic doesn’t take the key. Look at it in Settings, under Say anything.',
	money: 'Anthropic says there is no credit left on the key’s account.',
	limit: 'That was too much at once for the key’s limit. Try again in a minute.',
	busy: 'Anthropic has trouble right now. Try again in a moment.',
	offline: 'Your server can’t reach Anthropic. Is it online?',
	slow: 'It took too long, so it was stopped.',
	refused: 'The model wouldn’t answer that. Say it another way, or do it by hand.',
	long: 'That was too much for one go. Say it in smaller parts.',
	other: 'Something went wrong while asking Anthropic.'
} as const;
export type TroubleKind = keyof typeof TROUBLE;
export class BrainError extends Error {
	constructor(
		public kind: TroubleKind,
		cause?: unknown
	) {
		super(TROUBLE[kind], { cause });
	}
}
