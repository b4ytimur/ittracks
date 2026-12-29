import { describe, expect, it } from 'vitest';
import { STARTER } from '../units';
import { barsOf, before, countOf, countText, goOn, heldField, nextOpen, numberOf, pauseBetween, rowText, secondsOf, skipped, skippedPlace, startText, stepText, stillAt, valueOf, type GuidePlace } from './guide';

const row = (done = false) => ({ done, text: '', last: '', hold: null, note: null });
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

describe('a row held for a time', () => {
	const f = (id: string, type: string, unit: string | null = null, better: string | null = null) => ({ id, type, unit, better });
	const held = (...fields: ReturnType<typeof f>[]) => heldField(fields, STARTER)?.id;
	it('has a time, or a plain number in a unit of time', () => {
		expect(held(f('t', 'duration', 's'))).toBe('t');
		expect(held(f('t', 'duration'))).toBe('t');
		expect(held(f('n', 'count', 's'))).toBe('n');
		expect(held(f('n', 'number', 'Seconds'))).toBe('n');
		expect(held(f('w', 'number', 'kg'), f('n', 'count', 's'))).toBe('n');
	});
	it('has no number in another unit or none, and no time to beat', () => {
		expect(held(f('w', 'number', 'kg'), f('d', 'number', 'm'))).toBeUndefined();
		expect(held(f('r', 'count'))).toBeUndefined();
		expect(held(f('x', 'text', 's'))).toBeUndefined();
		expect(held(f('t', 'duration', 's', 'less'))).toBeUndefined();
		expect(held(f('n', 'count', 's', 'less'))).toBeUndefined();
	});
	it('isn’t one that counts something too, whose time may be that of each', () => {
		expect(held(f('r', 'count'), f('t', 'duration', 's'))).toBeUndefined();
		expect(held(f('n', 'count', 's'), f('r', 'count', 'reps'))).toBeUndefined();
	});
	it('counts in seconds whatever the unit, and gives back what was held in it', () => {
		const s = f('n', 'count', 's');
		const min = f('t', 'duration');
		expect([secondsOf(s, 30, STARTER), secondsOf(min, 1.5, STARTER), secondsOf(f('h', 'number', 'h'), 0.5, STARTER)]).toEqual([30, 90, 1800]);
		expect([secondsOf(s, 0, STARTER), secondsOf(s, null, STARTER), secondsOf(s, '30', STARTER)]).toEqual([null, null, null]);
		expect([valueOf(s, 12, STARTER), valueOf(min, 90, STARTER)]).toEqual([12, 1.5]);
	});
});

describe('a drop on a set', () => {
	const part = { mark: '↓', name: 'drop', one: 'drop', rest: 0, to: '10 kg' };
	/** Two sets, the first with a drop. */
	const dropped = (rows: string, o: Partial<GuidePlace> = {}) => {
		const p = sets('a', rows, { rest: { seconds: 60, name: 'Rest' }, ...o });
		p.rows[1] = { ...p.rows[1], part };
		return p;
	};
	it('is a step of its own, and no set more', () => {
		const p = [dropped('x--'), sets('b', '-')];
		expect(countOf(p)).toEqual({ all: 3, done: 1, left: 3 });
		expect(countText(p)).toBe('1 of 3 sets');
		expect(nextOpen(p, step('a', 0))).toEqual(step('a', 1));
		expect([0, 1, 2].map((r) => numberOf(p, step('a', r)))).toEqual([1, 1, 2]);
		expect(numberOf(p, step('b', 0))).toBe(3);
	});
	it('is said with its set', () => {
		const p = dropped('---');
		expect([0, 1, 2].map((r) => rowText(p, r))).toEqual(['Set 1 of 2', 'Set 1, drop', 'Set 2 of 2']);
		expect(stepText(p, 1)).toBe('A, set 1, drop');
	});
	it('comes without a rest, or with its own, and the rest comes after it', () => {
		const p = dropped('x--');
		expect(pauseBetween([p], step('a', 0), step('a', 1))).toBeNull();
		expect(pauseBetween([p], step('a', 1), step('a', 2))).toEqual({ seconds: 60, name: 'Rest' });
		p.rows[1] = { ...p.rows[1], part: { ...part, rest: 15 } };
		expect(pauseBetween([p], step('a', 0), step('a', 1))).toEqual({ seconds: 15, name: 'Short pause' });
		expect(pauseBetween([p], step('a', 1), null)).toBeNull();
	});
});

describe('a warm-up before the sets', () => {
	const lead = { mark: 'W', name: 'warm-up', one: 'warm-up' };
	/** A warm-up, then the sets. */
	const warmed = (rows: string, o: Partial<GuidePlace> = {}) => {
		const p = sets('a', rows, { rest: { seconds: 60, name: 'Rest' }, ...o });
		p.rows[0] = { ...p.rows[0], lead };
		return p;
	};
	it('is a step of its own, and no set more', () => {
		const p = [sets('b', 'x'), warmed('x--')];
		expect(countOf(p)).toEqual({ all: 3, done: 1, left: 2 });
		expect([0, 1, 2].map((r) => numberOf(p, step('a', r)))).toEqual([2, 2, 3]);
		expect(barsOf(p).map((b) => b.bars.length)).toEqual([1, 3]);
		// One after the last set counts with that.
		p[1].rows = [p[1].rows[1], p[1].rows[2], p[1].rows[0]];
		expect(numberOf(p, step('a', 2))).toBe(3);
	});
	it('is said for what it is', () => {
		const p = warmed('---');
		expect([0, 1, 2].map((r) => rowText(p, r))).toEqual(['Warm-up', 'Set 1 of 2', 'Set 2 of 2']);
		expect([stepText(p, 0), stepText(p, 1), stepText(warmed('--'), 1)]).toEqual(['A, warm-up', 'A, set 1', 'A']);
	});
	it('has the Task’s rest after it', () => {
		expect(pauseBetween([warmed('x--')], step('a', 0), step('a', 1))).toEqual({ seconds: 60, name: 'Rest' });
	});
});
