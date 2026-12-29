// Talking while a button is held: what a hold (hold.ts) does to the microphone (ears.ts) and to what makes words of the
// sound (listen.svelte.ts), and what shows meanwhile. The button is lit only once the first sound really came through, so
// nobody talks to a microphone that isn't there yet. What the words are for is not its business: `told` gets them.
//
//   opening ── first sound ──▶ hears ── let go ──▶ reading ── carried out ──▶ done
//      │                         ├──── on the words ──▶ edit ── let go ──▶ the words are handed over, and nothing is done
//      │                         └──── off both ──▶ away ── let go ──▶ cancelled
//      └ let go before that: too early, unless the phone's own question took the finger; then it goes on without one
import { openEars, type Ears } from './ears.ts';
import { SECONDS_MAX } from './hear.ts';
import type { Held, Where } from './hold.ts';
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

/** All that was heard, and why it is no more than that where it broke off. */
export interface Heard {
	words: string;
	why: string;
}
export interface Use {
	listen: (failed: (why: string) => void) => Listening;
	/** What was said, once it is over. It shows as being read until this is through. */
	told: (words: string) => Promise<unknown>;
	/** The words are to be changed before anything is done with them: those there are, at once, and all of them a moment later. */
	edit: (words: string, all: Promise<Heard>) => void;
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
	/** Where the finger is, or was last. */
	where: Where;
	/** The finger is gone already, or the phone itself took it. */
	gone: boolean;
	taken: boolean;
	/** It is over: only the last of the sound and its words are still on the way. */
	done: boolean;
	/** The words are being changed already, so what breaks off now is said there. */
	edits: boolean;
	why: string;
	timer?: ReturnType<typeof setTimeout>;
	ears?: Ears;
	words: Listening;
}

const NO = { NotAllowedError: 'The phone didn’t allow the microphone.', NotFoundError: 'There is no microphone here.' } as Record<string, string>;

export type Mode = '' | 'opening' | 'hears' | 'edit' | 'away' | 'reading';
/** What it shows for where the finger is while it hears. */
const HEARING = { button: 'hears', other: 'edit', off: 'away' } as const satisfies Record<Where, Mode>;

export class Talk {
	mode = $state<Mode>('');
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
		moved: (to) => {
			const run = this.#run;
			if (!run || run.done) return;
			run.where = to;
			if (this.#hears) this.mode = HEARING[to];
		},
		end: (how) => {
			const run = this.#run;
			if (!run || run.done) return;
			run.taken = how === 'taken';
			if (run.where === 'off') return this.drop();
			if (this.mode === 'opening') run.gone = true;
			else if (run.where === 'other') this.edit();
			else if (run.taken) this.hands = true;
			else void this.finish();
		}
	};
	get #hears() {
		return this.mode === 'hears' || this.mode === 'edit' || this.mode === 'away';
	}

	#start() {
		const mine = () => this.#run === run;
		const run: Run = { from: this.#now(), opened: null, where: 'button', gone: false, taken: false, done: false, edits: false, why: '', words: this.use.listen((why) => mine() && this.#broke(run, why)) };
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
			lost: () => mine() && !run.done && this.#broke(run, 'The phone closed the microphone.')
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
		this.mode = run.gone ? 'hears' : HEARING[run.where];
		run.timer = setTimeout(() => (this.mode === 'hears' ? this.finish() : this.edit()), LONGEST_MS);
	}
	/** Let go, or tapped where no finger is on it. */
	async finish() {
		const run = this.#run;
		if (!run || run.done) return;
		if (this.mode === 'opening') return this.drop();
		this.mode = 'reading';
		this.hands = false;
		const words = await this.#last(run);
		if (this.#run !== run) return;
		if (!words) return this.#stop('No words came through. Hold it and say it again.');
		try {
			await this.use.told(words);
		} finally {
			if (this.#run === run) this.#over();
		}
	}
	/** Let go on the words: whoever changes them gets them at once, so a phone brings its keyboard, which it does only
	    for as long as a press is being answered. */
	edit = () => {
		const run = this.#run;
		if (!run || run.done) return;
		run.edits = true;
		this.mode = '';
		this.hands = false;
		const all = this.#last(run).then((words) => {
			if (this.#run === run) this.#over();
			return { words, why: run.why };
		});
		this.use.edit(run.words.words, all);
	};
	/** The last of it: the sound a moment longer than the finger, and the words of all of it. */
	async #last(run: Run): Promise<string> {
		clearTimeout(run.timer);
		run.done = true;
		await new Promise((ok) => setTimeout(ok, TAIL_MS));
		run.ears?.close();
		return run.words.end();
	}
	drop = () => {
		if (!this.#run?.done) this.#stop('Cancelled.');
	};
	#broke(run: Run, why: string) {
		if (run.edits) return void (run.why = why);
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
		if (this.#hears) this.drop();
	};
	/** It goes for good. */
	end() {
		this.#run?.words.drop();
		this.#over();
	}
}
