import { describe, expect, it } from 'vitest';
import { addsIn, bySet, fitsKind, KIND, kindOf, partners, seatName, seatsOf, setsIn, setTexts } from './set-kind';

const set = (kg: number) => ({ kg });
const drop = (kg: number) => ({ kg, [KIND]: 'drop' });
const pause = (kg: number) => ({ kg, [KIND]: 'pause' });
const warm = (kg: number) => ({ kg, [KIND]: 'warmup' });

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

describe('a warm-up', () => {
	const rows = [warm(6), warm(9), set(12), drop(10), set(12)];
	it('leads up to the sets: none of them, nothing of it counts, and it hangs on nothing', () => {
		expect(seatsOf(rows).map((s) => seatName(s, 'set'))).toEqual(['warm-up', 'warm-up 2', 'set 1', 'set 1, drop', 'set 2']);
		expect(setsIn(rows)).toEqual([set(12), set(12)]);
		expect(addsIn(rows)).toEqual([set(12), drop(10), set(12)]);
		expect(bySet(rows).map((s) => s.length)).toEqual([1, 1, 2, 1]);
	});
	it('is said for what it is', () => {
		expect(setTexts(rows, (r) => `${r.kg} kg`)).toEqual(['warm-up 6 kg', 'warm-up 9 kg', '12 kg ↓ 10 kg', '12 kg']);
	});
	it('is matched with last time’s warm-ups, wherever they stood', () => {
		expect(partners([warm(0), set(0), warm(0), set(0)], rows)).toEqual([0, 2, 1, 4]);
		expect(partners([set(0), set(0)], rows)).toEqual([2, 4]);
	});
	it('is no set to hang on: a drop after it is one', () => {
		expect(seatsOf([set(12), warm(6), drop(10)]).map((s) => seatName(s, 'set'))).toEqual(['set 1', 'warm-up', 'set 2']);
	});
});
