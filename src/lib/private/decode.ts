// Decode: the moment private habits show, each of their names on the page turns from its pixel scramble into its letters,
// left to right, the rows top first, as if read off the lock. Only a name that says it is private (data-private) takes
// part, and only its text changes, ending exactly as the page set it; a name the page changes meanwhile is left to the
// page. With reduced motion nothing moves: the names are simply there.
import { PIXEL_BASE } from './scramble';

/** The pixel font's letters: a–z then A–Z (scramble.ts). */
const GLYPHS = 52;
/** How long one name takes, at most, and how far each row starts after the one above. */
const SPAN_MS = 520;
const ROW_MS = 70;
/** The rows that wait their turn: later ones start with the last, so a long page isn't kept waiting. */
const ROWS = 8;
/** A scrambled letter changes this often while it waits. */
const FLICKER_MS = 50;

const glyph = () => String.fromCharCode(PIXEL_BASE + Math.floor(Math.random() * GLYPHS));

/** The text as it reads `shown` of the way through: that share of its letters, the rest still pixels. */
function partly(target: string, shown: number) {
	const letters = [...target]; // by letter, so an emoji is never split in two
	const upTo = Math.floor(shown * letters.length);
	return letters.map((c, i) => (i < upTo || /\s/.test(c) ? c : glyph())).join('');
}

/** Decode every private name under `root` now. Returns a promise that settles when the last one reads in full. */
export function decodeNames(root: ParentNode = document): Promise<void> {
	if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
	const runs: { node: Text; target: string; last: string; start: number; span: number }[] = [];
	const now = performance.now();
	root.querySelectorAll<HTMLElement>('[data-private]').forEach((el, row) => {
		const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
			const target = n.data;
			if (!target.trim()) continue;
			// Scrambled at once, before the page paints its letters.
			const last = partly(target, 0);
			n.data = last;
			runs.push({ node: n, target, last, start: now + Math.min(row, ROWS) * ROW_MS, span: Math.min(SPAN_MS, 240 + target.length * 24) });
		}
	});
	if (!runs.length) return Promise.resolve();
	return new Promise((done) => {
		let flicked = 0;
		const frame = (t: number) => {
			const flick = t - flicked >= FLICKER_MS;
			if (flick) flicked = t;
			let left = 0;
			for (const r of runs) {
				if (!r.node.isConnected || r.node.data !== r.last) continue; // gone, or the page wrote it since: theirs now
				const shown = Math.max(0, Math.min(1, (t - r.start) / r.span));
				if (shown >= 1) {
					r.node.data = r.last = r.target;
					continue;
				}
				left++;
				if (flick) r.node.data = r.last = partly(r.target, shown);
			}
			if (left) requestAnimationFrame(frame);
			else done();
		};
		requestAnimationFrame(frame);
	});
}
