import { describe, expect, it } from 'vitest';
import { bySet, fitsKind, KIND, kindOf, partners, seatName, seatsOf, setsIn } from './set-kind';

const set = (kg: number) => ({ kg });
const drop = (kg: number) => ({ kg, [KIND]: 'drop' });
const pause = (kg: number) => ({ kg, [KIND]: 'pause' });

describe('what hangs on a set', () => {
	it('is part of it: the sets keep their numbers', () => {
		const rows = [set(12), set(12), drop(10), drop(8), pause(8), set(12), drop(10)];
		expect(seatsOf(rows).map((s) => seatName(s, 'set'))).toEqual(['set 1', 'set 2', 'set 2, drop', 'set 2, drop 2', 'set 2, after a short pause', 'set 3', 'set 3, drop']);
		expect(setsIn(rows)).toEqual([set(12), set(12), set(12)]);
		expect(bySet(rows).map((s) => s.length)).toEqual([1, 4, 2]);
	});
	it('needs a set to hang on: the first row is always one', () => {
		expect(setsIn([drop(10), drop(8)])).toEqual([drop(10)]);
		expect(seatName(seatsOf([drop(10)])[0], 'set')).toBe('set 1');
	});
	it('takes a kind it doesn’t know for a set, and refuses what is no kind', () => {
		expect(kindOf({ [KIND]: 'later' })).toBeNull();
		expect(setsIn([set(1), { [KIND]: 'later' }])).toHaveLength(2);
		expect([{}, drop(1), { [KIND]: 'later' }].every(fitsKind)).toBe(true);
		expect([{ [KIND]: 3 }, { [KIND]: 'x'.repeat(21) }].some(fitsKind)).toBe(false);
	});
	it('is matched with the same set’s, not with the next row', () => {
		const last = [set(12), drop(10), set(11)];
		expect(partners([set(0), set(0), set(0)], last)).toEqual([0, 2, -1]);
		expect(partners([set(0), drop(0), set(0), drop(0)], last)).toEqual([0, 1, 2, -1]);
		expect(partners([set(0), pause(0)], last)).toEqual([0, -1]);
	});
});
