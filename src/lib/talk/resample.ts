// Sound from one rate to another, block by block: a low-pass filter (windowed sinc) that remembers where the block before
// ended, so no seam is heard between two.

/** How many places between two samples the filter is worked out for. */
const FINE = 64;
/** How many of the slower rate's samples it looks to each side. */
const REACH = 16;

export function resampler(from: number, to: number): (block: Float32Array) => Float32Array {
	if (from === to) return (block) => block.slice();
	const step = from / to;
	const slow = Math.max(1, step);
	const half = Math.ceil(REACH * slow);
	// A little under half of the slower rate: what is above it would come back as another tone.
	const cut = 0.92 / slow;
	const filter = Float32Array.from({ length: half * FINE + 1 }, (_, i) => {
		const x = i / FINE;
		const sinc = i ? Math.sin(Math.PI * cut * x) / (Math.PI * cut * x) : 1;
		return cut * sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half));
	});
	let kept: Float32Array = new Float32Array(half);
	/** Where the next sample is taken, counted in `kept` and the block after it. */
	let at = half;
	return (block) => {
		const all = new Float32Array(kept.length + block.length);
		all.set(kept);
		all.set(block, kept.length);
		const out: number[] = [];
		for (; at + half < all.length; at += step) {
			let v = 0;
			for (let i = Math.ceil(at - half); i <= at + half; i++) v += all[i] * filter[Math.round(Math.abs(i - at) * FINE)];
			out.push(v);
		}
		const past = Math.max(0, Math.floor(at) - half);
		kept = all.slice(past);
		at -= past;
		return Float32Array.from(out);
	};
}
