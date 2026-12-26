import { describe, expect, it } from 'vitest';
import { PASSCODE_TRIES, throttle, throttles, waitAfter, waitWords } from './throttle';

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

it('has a passcode wait a minute after five, and up to fifteen', () => {
	expect([0, 4, 5, 6, 7, 8, 9, 10, 500].map((wrong) => waitAfter(PASSCODE_TRIES, wrong) / 60_000)).toEqual([0, 0, 1, 2, 4, 8, 15, 15, 15]);
});

describe('one for each key', () => {
	const rule = { free: 1, first: 1000, most: 1000 };
	it('has only that one wait', () => {
		const of = throttles(rule, () => 0);
		of('a').started();
		expect([of('a').wait(), of('b').wait()]).toEqual([1000, 0]);
	});
	it('forgets the ones not asked for longest when there are many, and any after a while', () => {
		let now = 0;
		const of = throttles({ ...rule, most: 8000 }, () => now, { most: 2, forget: 3000 });
		for (const key of ['a', 'b']) of(key).started();
		of('a');
		of('c').started();
		expect(['a', 'c', 'b'].map((key) => of(key).wait())).toEqual([1000, 1000, 0]);
		now = 2999;
		of('c').started();
		expect(of('c').wait()).toBe(2000);
		now = 2999 + 3000;
		of('c').started();
		expect(of('c').wait()).toBe(1000);
	});
});

it('says a wait in words', () => {
	expect([1, 1000, 7200, 59_000, 60_000, 61_000, 900_000].map(waitWords)).toEqual(['in a second', 'in a second', 'in 8 seconds', 'in 59 seconds', 'in a minute', 'in 2 minutes', 'in 15 minutes']);
});
