// Talking while a button is held: what a hold (hold.ts) does to the microphone (ears.ts), and what shows meanwhile. The
// button is lit only once the first sound really came through, so nobody talks to a microphone that isn't there yet.
//
//   opening ── first sound ──▶ hears ── let go ──▶ done
//      │                         └──── off the button ──▶ away ── let go ──▶ cancelled
//      └ let go before that: too early, unless the phone's own question took the finger; then it goes on without one
import { openEars, type Ears, type May, type Way } from './ears.ts';
import type { Held } from './hold.ts';
import { asked, seconds, type Try } from './tries.ts';

/** Given, but nothing comes through for this long: it won't. */
export const SILENT_MS = 3000;

export interface Use {
	may: () => May;
	/** Whether the microphone stays open once a try is over. */
	stays: () => boolean;
	way: () => Way;
	/** A try is over. */
	tried: (t: Try) => void;
	say: (text: string) => void;
	/** The app isn't on the screen. */
	hidden?: () => boolean;
	open?: typeof openEars;
	now?: () => number;
}

interface Run extends Omit<Try, 'at'> {
	from: number;
	/** The finger is gone already. */
	gone: boolean;
	silent?: ReturnType<typeof setTimeout>;
}

/** Since the app was opened: whether anything was tried, whether the microphone was given, and the pages opened since the last try. */
const since = { tried: false, given: false, moved: 0 };
export const movedOn = () => void since.moved++;
/** For a test: the app is opened anew. */
export const openedAnew = () => Object.assign(since, { tried: false, given: false, moved: 0 });

const NO = { NotAllowedError: 'The phone didn’t allow the microphone.', NotFoundError: 'There is no microphone here.' } as Record<string, string>;

export class Talk {
	mode = $state<'' | 'opening' | 'hears' | 'away'>('');
	/** It listens with no finger on the button: a tap ends it. */
	hands = $state(false);
	#ears: Ears | null = null;
	#run: Run | null = null;

	constructor(private use: Use) {}

	get on() {
		return this.mode !== '';
	}
	loud = () => this.#ears?.level() ?? 0;
	#now = () => (this.use.now ?? (() => performance.now()))();

	/** What the button's hold does. */
	readonly grip: Held = {
		ready: () => !this.on,
		// Early only where nothing is asked any more: a plain tap must not bring the phone's question up.
		likely: (at) => since.given && this.use.may() !== 'prompt' && this.#start(at),
		not: () => this.#over(),
		held: (at) => {
			const run = this.#run ?? this.#start(at);
			this.hands = false;
			this.mode = run.heard === null ? 'opening' : 'hears';
		},
		away: (off) => {
			if (this.mode === 'hears' || this.mode === 'away') this.mode = off ? 'away' : 'hears';
		},
		end: (how) => {
			const run = this.#run;
			if (!run || !this.on) return;
			if (how === 'taken') run.taken = true;
			if (how === 'away' || this.mode === 'away') return this.#stop('Cancelled.');
			if (this.mode === 'opening') run.gone = true;
			else if (how === 'taken') this.hands = true;
			else this.finish();
		}
	};

	#start(from: number): Run {
		const warm = !!this.#ears?.open;
		const way = this.use.way();
		const run: Run = { from, opened: null, heard: null, may: this.use.may(), first: !since.tried, moved: since.moved, warm, echo: way.echo, taken: false, gone: false };
		this.#run = run;
		if (warm) {
			run.opened = run.heard = this.#now() - from;
			return run;
		}
		const mine = () => this.#run === run;
		(this.use.open ?? openEars)(way, {
			opened: () => {
				since.given = true;
				if (!mine()) return;
				run.opened = this.#now() - from;
				run.silent = setTimeout(() => mine() && this.#fail(run, 'opened, but no sound came through', 'The microphone opened, but no sound came through.'), SILENT_MS);
			},
			heard: () => mine() && this.#heard(run),
			lost: () => mine() && this.on && this.#fail(run, 'the phone closed the microphone', 'The phone closed the microphone.')
		}).then(
			(ears) => {
				if (mine()) this.#ears = ears;
				else if (this.use.stays() && !this.#ears?.open) this.#ears = ears;
				else ears.close();
			},
			(e: unknown) => {
				if (!mine()) return;
				const name = e instanceof Error || e instanceof DOMException ? e.name : 'Error';
				this.#fail(run, `no microphone (${name})`, NO[name] ?? 'The microphone can’t be opened here.');
			}
		);
		return run;
	}
	#heard(run: Run) {
		clearTimeout(run.silent);
		run.heard = this.#now() - run.from;
		if (this.mode !== 'opening') return;
		if (this.use.hidden?.()) return this.#stop('Cancelled.');
		if (!run.gone) return void (this.mode = 'hears');
		// The phone's question ended the press, so nobody has to press a second time.
		if (run.taken || asked(run)) {
			this.hands = true;
			this.mode = 'hears';
		} else this.#stop('Hold it until it turns blue, then talk.');
	}
	/** Let go, or tapped where no finger is on it. */
	finish() {
		const heard = this.#run?.heard;
		this.#stop(heard == null ? 'Cancelled.' : `It heard you after ${seconds(heard)}. This is a test, so nothing was saved.`);
	}
	drop = () => this.#stop('Cancelled.');
	#fail(run: Run, failed: string, say: string) {
		run.failed = failed;
		const shown = this.on;
		this.#stop(shown ? say : '');
	}
	#stop(say: string) {
		const run = this.#run;
		if (run) {
			const { from: _, gone: __, silent: ___, ...t } = run;
			this.use.tried({ at: Date.now(), ...t, opened: t.opened && Math.round(t.opened), heard: t.heard && Math.round(t.heard) });
			Object.assign(since, { tried: true, moved: 0 });
		}
		this.#over(!!run?.failed);
		if (say) this.use.say(say);
	}
	/** The press is over. The microphone closes with it, or stays for the next one. */
	#over(close = false) {
		clearTimeout(this.#run?.silent);
		this.#run = null;
		this.mode = '';
		this.hands = false;
		if (close || !this.use.stays()) this.#shut();
	}
	#shut() {
		this.#ears?.close();
		this.#ears = null;
	}
	/** The app is left: no microphone stays open behind it. One that is still opening may only have the phone's question
	    over it, so that one is looked at once it hears. */
	leave = () => {
		if (this.mode === 'opening') return;
		this.#over(true);
	};
	/** It goes for good. */
	end() {
		this.#over(true);
	}
}
