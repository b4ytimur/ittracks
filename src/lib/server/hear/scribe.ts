// What turns speech into words, as this app sees it. Which engine that is, and where it runs, is the adapter's own
// business (sherpa.ts): another one is another file with this interface, and tests bring a scripted one.

/** One thing somebody says, from the first sound to the last. */
export interface Dictation {
	/** More of it: one channel, RATE samples a second, each from -1 to 1. Gives the words heard so far, which may still change. */
	take(sound: Float32Array): Promise<string>;
	/** That was all. Gives the words as they stay. */
	end(): Promise<string>;
	/** Nobody wants it any more. */
	drop(): void;
}
export interface Scribe {
	start(): Dictation;
	/** Somebody may talk soon: what takes long to start starts now. */
	wake(): void;
	/** Lets go of everything it holds. It can be started again. */
	close(): void;
}

/** Samples a second. */
export const RATE = 16_000;
