import { describe, expect, it } from 'vitest';
import { fitParts, fitSplit, addParts, convertParts, halves, mostTime, partsOf, shares, splitOf, withParts } from './parts';

describe('parts of a log’s time', () => {
	it('reads only numbers of nothing or more under each field', () => {
		expect(splitOf({ _split: { w: { a: 2, b: -1, c: 'x' }, bad: 3 } })).toEqual({ w: { a: 2 } });
		expect(splitOf({ _split: [1] })).toEqual({});
		expect(splitOf(undefined)).toEqual({});
	});
	it('are converted with their time, and never add up to more than it', () => {
		expect(convertParts({ w: { a: 20, b: 20, c: 20 } }, 1 / 60, 1)).toEqual({ w: { a: 0.333, b: 0.333, c: 0.333 } });
		const p = convertParts({ w: { a: 10, b: 10, c: 30 } }, 1 / 60, 0.833);
		expect(p).toEqual({ w: { a: 0.167, b: 0.167, c: 0.499 } });
	});
	it('counts the one value a Choice keeps as a part, with no time when it has none', () => {
		expect(partsOf({ w: 'a' }, 'w')).toEqual({ a: 0 });
		expect(partsOf({ w: 'a', _split: { w: { b: 3 } } }, 'w')).toEqual({ a: 0, b: 3 });
	});
	it('keeps the part with the most time, a tie keeping the one it had or the first option', () => {
		expect(mostTime({ a: 1, b: 2 }, 'a', ['a', 'b'])).toBe('b');
		expect(mostTime({ a: 2, b: 2 }, 'b', ['a', 'b'])).toBe('b');
		expect(mostTime({ a: 2, b: 2 }, 'c', ['b', 'a'])).toBe('b');
		expect(mostTime({}, 'a', ['a'])).toBeNull();
	});
	it('adds time, and an Undo that takes a part to nothing takes it off; one nothing came off stays', () => {
		expect(addParts({ a: 0, b: 4 }, { b: -4 })).toEqual({ a: 0 });
		expect(addParts({ b: 4 }, { b: -6 })).toEqual({});
		expect(addParts({ b: 4 }, { c: 1.5 })).toEqual({ b: 4, c: 1.5 });
	});
	it('writes the parts and the one value beside the other values', () => {
		expect(withParts({ t: 25, _summary: true }, 'w', { a: 10.5, b: 14.5 }, ['a', 'b'])).toEqual({ t: 25, _summary: true, w: 'b', _split: { w: { a: 10.5, b: 14.5 } } });
		expect(withParts({ w: 'b', _split: { w: { b: 3 } } }, 'w', { b: -3 }, ['a', 'b'])).toEqual({ _split: { w: {} } });
	});
	it('fits the parts into the time that is left, the longest giving first', () => {
		expect(fitParts({ a: 3, b: 10 }, 9)).toEqual({ a: 3, b: 6 });
		expect(fitParts({ a: 3, b: 4 }, 2)).toEqual({ a: 2 });
		expect(fitParts({ a: 1, b: 0 }, 0)).toEqual({ b: 0 });
		expect(fitSplit({ t: 0, w: 'a', _split: { w: { a: 1 } } }, 0)).toEqual({ t: 0, _split: { w: {} } });
		expect(fitSplit({ t: 5, w: 'a', _split: { w: { a: 1 } } }, 5)).toEqual({ t: 5, w: 'a', _split: { w: { a: 1 } } });
	});
	it('shares a round’s minutes out by each part’s seconds in halves that add up', () => {
		expect(shares({ a: 630, b: 870 }, 25)).toEqual({ a: 10.5, b: 14.5 });
		expect(shares({ a: 100, b: 100, c: 100 }, 1)).toEqual({ a: 0.5, b: 0.5 });
		const s = shares({ a: 7, b: 13, _: 1500 }, 25);
		expect(Object.values(s).reduce((x, y) => x + y, 0)).toBe(25);
		expect(shares({ a: 600 }, -10)).toEqual({ a: -10 });
		expect(shares({}, 5)).toEqual({});
	});
	it('reads halves of a minute', () => {
		expect([halves(10.5), halves(0.5), halves(14), halves(3.9), halves(-2.5)]).toEqual(['10½', '½', '14', '4', '−2½']);
	});
});
