// A private habit's name while it is locked: two made-up words, the same every day, written in letters only the pixel
// font draws (static/fonts/ittracks-pixels.woff2, made by scripts/pixel-font.py). The words come
// from the habit's id, never its name, so they say nothing about it; their length is about the same for every habit.
// Anywhere one is shown it draws as coarse grey pixel type, with no change to the page that shows it.

/** The first of the 52 characters the pixel font draws: a to z, then A to Z, in Unicode's Private Use Area. */
export const PIXEL_BASE = 0xe000;
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = LOWER.toUpperCase();

/** Ordinary letters as the pixel font's: a stays a, but drawn in pixels. Anything else (a space) is left as it is. */
export function toPixels(text: string): string {
	let out = '';
	for (const ch of text) {
		const lo = LOWER.indexOf(ch);
		const up = UPPER.indexOf(ch);
		out += lo >= 0 ? String.fromCharCode(PIXEL_BASE + lo) : up >= 0 ? String.fromCharCode(PIXEL_BASE + 26 + up) : ch;
	}
	return out;
}

/** The ordinary letters behind pixel letters: what a scramble spells, for a test or a screen reader's label. */
export function fromPixels(text: string): string {
	let out = '';
	for (const ch of text) {
		const n = ch.charCodeAt(0) - PIXEL_BASE;
		out += n >= 0 && n < 26 ? LOWER[n] : n >= 26 && n < 52 ? UPPER[n - 26] : ch;
	}
	return out;
}

/** What a locked name is called where it is heard instead of seen. */
export const LOCKED_NAME = 'Private habit';
/** A text as it is said: each locked name in it is "Private habit", since a screen reader can't read pixel letters. */
export const spoken = (text: string) => text.replace(/[\ue000-\ue033]+(?: [\ue000-\ue033]+)?/g, LOCKED_NAME);

/** Whether a text holds pixel letters: a locked name, or one inside a sentence. */
export const hasPixels = (text: string) => /[-]/.test(text);

/** FNV-1a: the same small number from the same id, on the server and in a test. */
function seedOf(id: string) {
	let h = 0x811c9dc5;
	for (let i = 0; i < id.length; i++) {
		h ^= id.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

/** mulberry32: a run of numbers from the seed. */
function runOf(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const OPEN = 'bdfgklmnprstvz';
const VOWEL = 'aeiou';
const CLOSE = 'lmnrstk';

/** A word of two sounds, 4 to 6 letters: "vorkel", "tamsi". */
function word(next: () => number) {
	const pick = (s: string) => s[Math.floor(next() * s.length)];
	let w = '';
	for (let i = 0; i < 2; i++) {
		w += pick(OPEN) + pick(VOWEL);
		if (next() < 0.45) w += pick(CLOSE);
	}
	return w;
}

/** The two words, in ordinary letters: "Vorkel tamsi". */
export function scrambleWords(id: string): string {
	const next = runOf(seedOf(id));
	const first = word(next);
	return first[0].toUpperCase() + first.slice(1) + ' ' + word(next);
}

/** A locked name: the two words in pixel letters. */
export const scrambleOf = (id: string) => toPixels(scrambleWords(id));
