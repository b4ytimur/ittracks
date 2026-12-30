// What somebody says, as it arrives: a page sends it in pieces, numbered from 0, and gets the words so far with each. A
// piece sent twice (its answer got lost) is heard once. Nothing is written down here: the sound is gone once it is read,
// and the words go back to the page alone.
import { SECONDS_MAX } from '#lib/talk/hear.ts';
import { ActionError } from '../core/actor';
import { hearState, modelDir } from './model';
import { RATE, type Dictation, type Scribe } from './scribe';
import { sherpa } from './sherpa';

/** Nothing more came for this long: the page is gone. */
const GONE_MS = 5 * 60_000;

interface Said {
	id: string;
	at: number;
	/** The piece that comes next. */
	next: number;
	samples: number;
	ended: boolean;
	it: Dictation;
	words: Promise<string>;
}
/** One for each account: somebody who starts again is done with what was before. */
const said = new Map<string, Said>();

let scribe: Scribe | null = null;
const theScribe = () => (scribe ??= sherpa(modelDir()));
/** For tests: another one, or none. */
export function setScribe(s: Scribe | null) {
	said.clear();
	scribe = s;
}
/** The model's files go: whatever has them open lets go first. */
export function stopHearing() {
	said.clear();
	scribe?.close();
	scribe = null;
}

/** Somebody who may talk soon opened the app: their first words don't wait for the engine to start. */
export function wake() {
	if (scribe || hearState().state === 'on') theScribe().wake();
}

export interface Piece {
	/** Which thing somebody says, by the page's own id. */
	id: string;
	n: number;
	sound: Float32Array;
	/** 'end': that was all. 'drop': it isn't wanted any more. */
	last?: 'end' | 'drop';
}

export async function hear(accountId: string, p: Piece, now = Date.now()): Promise<{ words: string }> {
	for (const [k, s] of said)
		if (now - s.at > GONE_MS) {
			if (!s.ended) s.it.drop();
			said.delete(k);
		}
	let s = said.get(accountId);
	if (s?.id !== p.id) {
		if (p.last === 'drop') return { words: '' };
		if (p.n !== 0) throw new ActionError('conflict', 'The start of what you said is gone. Say it again.');
		if (!scribe && hearState().state !== 'on') throw new ActionError('conflict', 'Talking is off: turn it on in Settings, under Say anything.');
		if (s && !s.ended) s.it.drop();
		said.set(accountId, (s = { id: p.id, at: now, next: 0, samples: 0, ended: false, it: theScribe().start(), words: Promise.resolve('') }));
	}
	s.at = now;
	if (p.last === 'drop') {
		if (!s.ended) s.it.drop();
		said.delete(accountId);
		return { words: '' };
	}
	if (p.n > s.next) throw new ActionError('conflict', 'A part of what you said got lost. Say it again.');
	if (p.n === s.next && !s.ended) {
		s.next++;
		s.samples += p.sound.length;
		if (s.samples > SECONDS_MAX * RATE) {
			s.it.drop();
			said.delete(accountId);
			throw new ActionError('invalid', 'That was longer than two minutes. Say it in smaller parts.');
		}
		const { it, words: before } = s;
		// The first piece may be empty: an engine that sleeps again wakes while the microphone still opens.
		const more = p.sound.length || !p.n ? it.take(p.sound) : before;
		s.ended = p.last === 'end';
		s.words = s.ended ? more.then(() => it.end()) : more;
		// Said by whoever waits for it; the next piece fails the same way.
		s.words.catch(() => undefined);
	}
	try {
		return { words: tidy(await s.words) };
	} catch (e) {
		console.error('The speech engine failed', e);
		if (said.get(accountId) === s) said.delete(accountId);
		throw new ActionError('conflict', 'Your words couldn’t be read. Try again, or type them.');
	}
}

/** The words without what the model adds of its own: the language it heard, as a tag at the end. */
export const tidy = (words: string) => words.replace(/<[\w-]+>/g, '').replace(/\s+/g, ' ').trim();
