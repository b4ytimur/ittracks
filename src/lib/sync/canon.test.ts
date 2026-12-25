import { describe, expect, it } from 'vitest';
import { canon, same } from './canon';

describe('canonical JSON', () => {
	it('is one text for one value', () => {
		expect(canon({ b: [1, { d: null, c: 'é' }], a: true, B: undefined })).toBe('{"a":true,"b":[1,{"c":"é","d":null}]}');
		expect(canon([undefined, 1e21, -0, 0.1 + 0.2])).toBe('[null,1e+21,0,0.30000000000000004]');
		// By UTF-16 code unit, as RFC 8785 asks: an emoji before a private-use character.
		expect(canon({ '\uE000': 1, '\u{1F600}': 2 })).toBe('{"\u{1F600}":2,"\uE000":1}');
	});
	it('refuses what JSON has no word for', () => {
		for (const x of [NaN, Infinity, () => 1, 1n]) expect(() => canon(x)).toThrow(TypeError);
	});
	it('compares by value', () => {
		expect([same({ a: 1, b: 2 }, { b: 2, a: 1 }), same(undefined, null), same('1', 1)]).toEqual([true, true, false]);
	});
});
