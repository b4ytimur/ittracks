// Talking while a button is held: what a hold (hold.ts) does to the microphone (ears.ts) and to what makes words of the
// sound (listen.svelte.ts), and what shows meanwhile. The button is lit only once the first sound really came through, so
// nobody talks to a microphone that isn't there yet. What the words are for is not its business: `told` gets them.
//
//   opening ── first sound ──▶ hears ── let go ──▶ reading ── carried out ──▶ done
//      │                         └──── off the button ──▶ away ── let go ──▶ cancelled
//      └ let go before that: too early, unless the phone's own question took the finger; then it goes on without one
import { openEars, type Ears } from './ears.ts';
import { SECONDS_MAX } from './hear.ts';
import type { Held } from './hold.ts';
import type { Listening } from './listen.svelte.ts';

/** Given, but nothing comes through for this long: it won't. */
export const SILENT_MS = 3000;
/** Nobody reads a question and answers it faster than this, and no microphone seen so far takes as long to open. What the
    browser says of it is no help: an iPhone says it would ask when it doesn't. */
export const ASKED_MS = 1500;
/** The microphone stays open this much longer than the finger: the last word is often still on its way. */
export const TAIL_MS = 250;
/** Somebody who goes on without a finger may have forgotten it. */
const LONGEST_MS = (SECONDS_MAX - 5) * 1000;

export interface Use {
	listen: (failed: (why: string) => void) => Listening;
	/** What was said, once it is over. It shows as being read until this is through. */
	told: (words: string) => Promise<unknown>;
	/** It couldn't be heard to the end: the words until then, and why. */
	broke: (words: string, why: string) => void;
	say: (text: string) => void;
	/** The app isn't on the screen. */
	hidden?: () => boolean;
	open?: typeof openEars;
	now?: () => number;
}

interface Run {
	from: number;
	/** The browser gave the microphone after this long. */
	opened: number | null;
	/** The finger is gone already, or the phone itself took it. */
	gone: boolean;
	taken: boolean;
	timer?: ReturnType<typeof setTimeout>;
	ears?: Ears;
	words: Listening;
}

const NO = { NotAllowedError: 'The phone didn’t allow the microphone.', NotFoundError: 'There is no microphone here.' } as Record<string, string>;

export class Talk {
	mode = $state<'' | 'opening' | 'hears' | 'away' | 'reading'>('');
	/** It listens with no finger on the button: a tap ends it. */
	hands = $state(false);
	#run = $state.raw<Run | null>(null);
	/** What it made of it so far. */
	words = $derived(this.#run?.words.words ?? '');

	constructor(private use: Use) {}

	get on() {
		return this.mode !== '';
	}
	loud = () => this.#run?.ears?.level() ?? 0;
	#now = () => (this.use.now ?? (() => performance.now()))();

	/** What the button's hold does. */
	readonly grip: Held = {
		ready: () => !this.on,
		held: () => this.#start(),
		away: (off) => {
			if (this.mode === 'hears' || this.mode === 'away') this.mode = off ? 'away' : 'hears';
		},
		end: (how) => {
			const run = this.#run;
			if (!run || this.mode === 'reading') return;
			if (how === 'away' || this.mode === 'away') return this.drop();
			run.taken = how === 'taken';
			if (this.mode === 'opening') run.gone = true;
			else if (run.taken) this.hands = true;
			else void this.finish();
		}
	};

	#start() {
		const mine = () => this.#run === run;
		const run: Run = { from: this.#now(), opened: null, gone: false, taken: false, words: this.use.listen((why) => mine() && this.#broke(run, why)) };
		this.#run = run;
		this.hands = false;
		this.mode = 'opening';
		(this.use.open ?? openEars)({
			opened: () => {
				if (!mine()) return;
				run.opened = this.#now() - run.from;
				run.timer = setTimeout(() => mine() && this.#stop('The microphone opened, but no sound came through.'), SILENT_MS);
			},
			heard: () => mine() && this.#heard(run),
			sound: (block) => mine() && run.words.take(block),
			lost: () => mine() && this.mode !== 'reading' && this.#broke(run, 'The phone closed the microphone.')
		}).then(
			(ears) => {
				if (mine()) run.ears = ears;
				else ears.close();
			},
			(e: unknown) => mine() && this.#stop(NO[(e as Error | null)?.name ?? ''] ?? 'The microphone can’t be opened here.')
		);
	}
	#heard(run: Run) {
		clearTimeout(run.timer);
		if (this.mode !== 'opening') return;
		if (this.use.hidden?.()) return this.drop();
		// The phone's question ended the press, so nobody has to press a second time.
		if (run.gone && !run.taken && (run.opened ?? 0) < ASKED_MS) return this.#stop('Hold it until it turns blue, then talk.');
		this.hands = run.gone;
		this.mode = 'hears';
		run.timer = setTimeout(() => this.finish(), LONGEST_MS);
	}
	/** Let go, or tapped where no finger is on it. */
	async finish() {
		const run = this.#run;
		if (!run || this.mode === 'reading') return;
		if (this.mode === 'opening') return this.drop();
		clearTimeout(run.timer);
		this.mode = 'reading';
		this.hands = false;
		await new Promise((ok) => setTimeout(ok, TAIL_MS));
		if (this.#run !== run) return;
		run.ears?.close();
		const words = await run.words.end();
		if (this.#run !== run) return;
		if (!words) return this.#stop('No words came through. Hold it and say it again.');
		try {
			await this.use.told(words);
		} finally {
			if (this.#run === run) this.#over();
		}
	}
	drop = () => {
		if (this.mode !== 'reading') this.#stop('Cancelled.');
	};
	#broke(run: Run, why: string) {
		const { words } = run.words;
		if (!words) return this.#stop(why);
		run.words.drop();
		this.#over();
		this.use.broke(words, why);
	}
	#stop(say: string) {
		this.#run?.words.drop();
		this.#over();
		this.use.say(say);
	}
	#over() {
		clearTimeout(this.#run?.timer);
		this.#run?.ears?.close();
		this.#run = null;
		this.mode = '';
		this.hands = false;
	}
	/** The app is left: no microphone stays open behind it. One that is still opening may only have the phone's question
	    over it, so that one is looked at once it hears; what was said already is carried out. */
	leave = () => {
		if (this.mode === 'hears' || this.mode === 'away') this.drop();
	};
	/** It goes for good. */
	end() {
		this.#run?.words.drop();
		this.#over();
	}
}
