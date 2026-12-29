import { describe, expect, it } from 'vitest';
import { before, countText, goOn, nextOpen, numberOf, rowText, skipped, skippedPlace, startText, stepText, stillAt, type GuidePlace } from './guide';

const row = (done = false) => ({ done, text: '', last: '', hold: null });
/** A place of sets, "x" for one done. */
const sets = (key: string, rows: string, o: Partial<GuidePlace> = {}): GuidePlace => ({ key, slot: key, name: key.toUpperCase(), words: { one: 'set', many: 'sets' }, rows: [...rows].map((c) => row(c === 'x')), rest: null, once: null, ...o });
const tickBox = (key: string, done = false): GuidePlace => ({ ...sets(key, done ? 'x' : '-'), words: null });
const step = (key: string, r = 0) => ({ key, row: r });

describe('which step comes next', () => {
	it('goes on after what was done last, and comes back for the ones left out', () => {
		expect(goOn([sets('a', '--'), sets('b', '-')])).toEqual(step('a', 0));
		expect(goOn([sets('a', 'x-'), sets('b', 'x-')])).toEqual(step('b', 1));
		expect(goOn([sets('a', 'x-'), sets('b', 'xx')])).toEqual(step('a', 1));
		expect(goOn([sets('a', 'xx')])).toBeNull();
	});
	it('is the next one to do, in its place and then in the others', () => {
		const p = [sets('a', 'x-'), sets('b', '--')];
		expect(nextOpen(p, null)).toEqual(step('a', 1));
		expect(nextOpen(p, step('a', 1))).toEqual(step('b', 0));
	});
	it('goes back for what was left out, and is none once all are done', () => {
		expect(nextOpen([sets('a', '-x'), sets('b', 'xx')], step('b', 1))).toEqual(step('a', 0));
		expect(nextOpen([sets('a', 'xx'), sets('b', 'xx')], step('b', 1))).toBeNull();
	});
	it('is itself last, where nothing was filled in to log', () => {
		expect(nextOpen([sets('a', 'x'), tickBox('b')], step('b'))).toEqual(step('b'));
		expect(nextOpen([tickBox('a'), tickBox('b')], step('b'))).toEqual(step('a'));
	});
	it('left out, only further on: after the last comes the end', () => {
		const p = [sets('a', '-x-'), sets('b', '--')];
		expect(skipped(p, step('a', 0))).toEqual(step('a', 2));
		expect(skippedPlace(p, step('a', 0))).toEqual(step('b', 0));
		expect(skipped(p, step('b', 1))).toBeNull();
		expect(skippedPlace(p, step('b', 0))).toBeNull();
	});
	it('goes back one at a time, done or not, from the end too', () => {
		const p = [sets('a', 'xx'), sets('b', 'x-')];
		expect(before(p, step('b', 0))).toEqual(step('a', 1));
		expect(before(p, step('a', 0))).toBeNull();
		expect(before(p, null)).toEqual(step('b', 1));
	});
});

describe('a step whose places changed under it', () => {
	it('stays, moves to the Task that came to its place, or to the last set left', () => {
		const at = { ...step('p|push', 1), slot: 'p' };
		expect(stillAt([sets('p|push', '--')], at)).toEqual(step('p|push', 1));
		expect(stillAt([sets('p|dip', '---', { slot: 'p' })], at)).toEqual(step('p|dip', 1));
		expect(stillAt([sets('p|push', '-')], at)).toEqual(step('p|push', 0));
	});
	it('is none once its place is gone', () => {
		expect(stillAt([sets('q', '--')], { ...step('p', 1), slot: 'p' })).toBeNull();
	});
});

describe('what it says', () => {
	const half = [sets('a', 'xx'), sets('b', '-x-')];
	it('counts in the Tasks’ own word where they share one', () => {
		expect(countText(half)).toBe('3 of 5 sets');
		expect(countText([sets('a', 'x-'), tickBox('b')])).toBe('1 of 3 done');
		expect(numberOf(half, step('b', 2))).toBe(5);
	});
	it('starts, goes on where it was left, and offers nothing once all is done', () => {
		expect(startText([sets('a', '--'), sets('b', '-')])).toEqual({ label: 'Start', line: '3 sets, one at a time' });
		expect(startText([sets('a', '-'), tickBox('b')])).toEqual({ label: 'Start', line: '2 things, one at a time' });
		expect(startText(half)).toEqual({ label: 'Go on', line: 'With set 5 of 5' });
		expect(startText([sets('a', 'x')])).toBeNull();
	});
	it('names a row by its place, and what is one thing by its name alone', () => {
		expect(rowText(half[1], 0)).toBe('Set 1 of 3');
		expect(rowText(sets('a', '-'), 0)).toBe('Set 1');
		expect(rowText(tickBox('a'), 0)).toBe('');
		expect(stepText(half[1], 2)).toBe('B, set 3');
		expect(stepText(sets('a', '-'), 0)).toBe('A');
	});
});
