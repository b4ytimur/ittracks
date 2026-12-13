// (m) The dust is one frozen table: at most 48 specks, every value finite, nothing random where it is drawn, and every
// brightness a place within its theme's range (0 to 1). The design's own seed is regenerated here, so the table can't
// drift from what was approved.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { DUST, type Mote } from './dust.ts';

it('holds at most 48 specks, frozen, each value finite and in its range', () => {
	expect(DUST.length).toBeLessThanOrEqual(48);
	expect(Object.isFrozen(DUST) && DUST.every((m) => Object.isFrozen(m))).toBe(true);
	const out: string[] = [];
	DUST.forEach((m, i) => {
		const bad = (why: string) => out.push(`speck ${i}: ${why}`);
		for (const [k, v] of Object.entries(m)) if (typeof v === 'number' && !Number.isFinite(v)) bad(`${k} is ${v}`);
		if (!(m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1)) bad('off its band');
		if (!(m.bright >= 0 && m.bright <= 1)) bad(`bright ${m.bright} is outside 0–1`);
		if (!(m.size > 0 && m.drift > 0 && m.sway > 0 && m.delay <= 0)) bad('a size or a time out of range');
		if (m.soft ? !(m.peak! > 0 && m.peak! <= 1) : m.peak !== undefined) bad('a peak only a soft speck has, between 0 and 1');
	});
	expect(out).toEqual([]);
	for (const f of ['src/lib/ui/dust.ts', 'src/lib/ui/Ground.svelte']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/Math\.random|getRandomValues|randomUUID/);
});

it('is the approved seed: 48 specks, 45 small and 3 soft, behind the modules', () => {
	// The design's generator, as drawn: a Park–Miller sequence from 20251, with no specks in front of the modules.
	let x = 20251;
	const r = () => ((x = (x * 16807) % 2147483647), (x - 1) / 2147483646);
	const round = (v: number, n = 4) => +v.toFixed(n);
	const seed: Mote[] = Array.from({ length: 48 }, (_, i) => {
		const soft = r() < 0.12;
		const s = +(soft ? 5 + r() * 9 : 1 + r() * 1.8).toFixed(1);
		const o = +(soft ? 0.05 + r() * 0.07 : 0.2 + r() * 0.5).toFixed(3);
		const left = +(r() * 100).toFixed(2);
		const top = +(r() * 110).toFixed(2);
		const blur = soft ? +(2 + r() * 3).toFixed(1) : 0;
		const [drift, delay, sway] = [+(24 + r() * 30).toFixed(1), +(-r() * 54).toFixed(1), +(5 + r() * 7).toFixed(1)];
		// Fractions of the band (the design's y ran to 110%), sizes in pitches (24px), brightness as a place in the range;
		// a soft speck's glow takes in its blur, and its middle is as bright as the blurred disc's.
		const m: Mote = { x: round(left / 100), y: round(top / 110), size: round(soft ? (s + 4 * blur) / 24 : s / 24), bright: round(soft ? (o - 0.05) / 0.07 : (o - 0.2) / 0.5, 3), path: 'abcd'[i % 4] as Mote['path'], drift, delay, sway };
		return soft ? { ...m, soft: true, peak: round(1 - Math.exp(-((s / 2) ** 2) / (2 * blur ** 2)), 3) } : m;
	});
	expect(DUST).toEqual(seed);
	expect(DUST.filter((m) => m.soft)).toHaveLength(3);
});
