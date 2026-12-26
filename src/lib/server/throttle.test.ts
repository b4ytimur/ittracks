import { describe, expect, it } from 'vitest';
import { throttle } from './throttle';

describe('a throttle', () => {
	const rule = { free: 3, first: 1000, most: 5000 };
	it('has nobody wait for the first few, then twice as long after each, up to the most', () => {
		let now = 0;
		const t = throttle(rule, () => now);
		const waits = Array.from({ length: 7 }, () => {
			t.started();
			const wait = t.wait();
			now += wait;
			return wait;
		});
		expect(waits).toEqual([0, 0, 1000, 2000, 4000, 5000, 5000]);
		expect(t.wait()).toBe(0);
	});
	it('starts over once one passed', () => {
		const t = throttle(rule, () => 0);
		for (let i = 0; i < 5; i++) t.started();
		expect(t.wait()).toBe(4000);
		t.passed();
		t.started();
		expect(t.wait()).toBe(0);
	});
});
