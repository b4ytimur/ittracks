// What somebody says, on its way to words: the sound goes to the server in pieces, one request at a time, and each
// answer has the words so far (api/hear). A piece whose answer got lost is sent again; the server hears it once.
import { SAMPLES_MAX, RATE } from './hear.ts';

export interface Piece {
	id: string;
	n: number;
	sound: Float32Array;
	last?: 'end' | 'drop';
}
export type Answered = { ok: true; words: string } | { ok: false; why: string; /** Nothing came back. */ lost?: true };
export type Send = (p: Piece) => Promise<Answered>;

export interface Listening {
	/** The words so far, which may still change. */
	readonly words: string;
	take(sound: Float32Array): void;
	/** That was all: the words as they stay. */
	end(): Promise<string>;
	/** Not wanted any more. */
	drop(): void;
}

/** As much sound as is worth a request. */
const PIECE = 0.25 * RATE;
/** How often one is sent when nothing comes back, and how long it waits in between. */
const TRIES = 5;
const AGAIN_MS = 500;

export const send: Send = async ({ id, n, sound, last }) => {
	const body = Int16Array.from(sound, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))));
	const r = await fetch(`/api/hear?${new URLSearchParams({ id, n: String(n), ...(last ? { last } : {}) })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', accept: 'application/json' }, body }).catch(() => null);
	const b = (await r?.json().catch(() => null)) as { words?: string; message?: string } | null | undefined;
	if (r?.ok && typeof b?.words === 'string') return { ok: true, words: b.words };
	if (!r || r.ok) return { ok: false, why: 'ittracks can’t be reached.', lost: true };
	return { ok: false, why: b?.message ?? 'Something went wrong. Try again.' };
};

/** Somebody may talk soon: what reads the words takes seconds to start, so it starts now. */
export const wake = () => void fetch('/api/hear?wake=1', { method: 'POST', headers: { accept: 'application/json' } }).catch(() => undefined);

export function listen(o: { send: Send; id: string; /** It can't go on, and why. */ failed: (why: string) => void }): Listening {
	let words = $state('');
	let waiting = new Float32Array(0);
	let ends = false;
	let over = false;
	let more = () => {};

	async function deliver(p: Piece): Promise<string | null> {
		for (let i = 1; ; i++) {
			const r = await o.send(p);
			if (over) return null;
			if (r.ok) return r.words;
			if (!r.lost || i === TRIES) {
				over = true;
				o.failed(r.why);
				return null;
			}
			await new Promise((ok) => setTimeout(ok, AGAIN_MS));
		}
	}
	const done = (async () => {
		// The first piece is empty and goes at once: what reads the words may be asleep again.
		for (let n = 0; ; n++) {
			const sound = waiting.slice(0, SAMPLES_MAX);
			waiting = waiting.slice(SAMPLES_MAX);
			const last = ends && !waiting.length;
			const now = await deliver({ id: o.id, n, sound, ...(last ? { last: 'end' as const } : {}) });
			if (now === null) return words;
			words = now;
			if (last) return words;
			while (!over && !ends && waiting.length < PIECE) await new Promise<void>((ok) => (more = ok));
			if (over) return words;
		}
	})();
	return {
		get words() {
			return words;
		},
		take(sound) {
			if (over || ends) return;
			const all = new Float32Array(waiting.length + sound.length);
			all.set(waiting);
			all.set(sound, waiting.length);
			waiting = all;
			more();
		},
		end() {
			ends = true;
			more();
			return done;
		},
		drop() {
			if (over) return;
			over = true;
			more();
			void o.send({ id: o.id, n: 0, sound: new Float32Array(0), last: 'drop' });
		}
	};
}
