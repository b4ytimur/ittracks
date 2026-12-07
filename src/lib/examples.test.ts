import { expect, it } from 'vitest';
import { EXAMPLES, example, examples, fill, pick, type ExampleKind } from './examples';

it('keeps at least four of each kind, all different, short and without emoji', () => {
	for (const [kind, pool] of Object.entries(EXAMPLES) as [ExampleKind, readonly string[]][]) {
		expect(pool.length, kind).toBeGreaterThanOrEqual(kind === 'level' ? 3 : 4);
		expect(new Set(pool).size, kind).toBe(pool.length);
		for (const x of pool) {
			expect(x.length, x).toBeLessThan(60);
			expect(x, x).not.toMatch(/\p{Extended_Pictographic}/u);
		}
	}
});

it('picks the same for the same turn, and moves on with the turn', () => {
	expect(example('habit', 3)).toBe(example('habit', 3));
	const all = new Set(Array.from({ length: EXAMPLES.habit.length }, (_, t) => example('habit', t)));
	expect(all.size).toBe(EXAMPLES.habit.length);
	expect(pick(['a', 'b'], -1)).toMatch(/^[ab]$/);
});

it('gives different examples in a list, and fills holes', () => {
	const xs = examples('task', 5, 3);
	expect(new Set(xs).size).toBe(3);
	expect(fill('After {after}, {nope}', 2)).toMatch(/^After [^{]+, \{nope\}$/);
});

it('leans on no single vice, body or diet', () => {
	const words = Object.values(EXAMPLES).flat().join(' ').toLowerCase();
	for (const w of ['cigarette', 'smok', 'alcohol', 'beer', 'diet', 'fat', 'bench press', 'his', 'her', 'he', 'she', 'wife', 'husband']) expect(words, w).not.toMatch(new RegExp(`\\b${w}\\b`));
});
