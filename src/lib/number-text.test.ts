import { describe, expect, it } from 'vitest';
import { numberIn } from './log/plan';
import { readNumber } from './number-text';
import { timeIn } from './time-text';

describe('a number as typed', () => {
	it.each([
		['12', 12],
		['62,5', 62.5],
		['62.5', 62.5],
		['−3', -3],
		['10,000', 10000],
		['1,234,567', 1234567],
		['1,234.5', 1234.5],
		['1.234.567', 1234567],
		['0,125', 0.125],
		['72.125', 72.125],
		['12,3456', 12.3456],
		['7,', 7]
	])('%s', (text, n) => expect(readNumber(text, false)).toBe(n));
	it.each(['', 'ten', '1:30', '1,2,3', '12 kg'])('“%s” isn’t one', (text) => expect(readNumber(text, false)).toBeNaN());
	it('takes one comma for a decimal where the device writes them so', () => {
		expect(readNumber('62,125', true)).toBe(62.125);
		expect(readNumber('1,234,567', true)).toBe(1234567);
	});
	it('is read the same in a plan line and in a time field', () => {
		expect(numberIn('10,000 steps')).toBe(10000);
		expect(numberIn('62,5 kg')).toBe(62.5);
		expect(timeIn('1,200', 1)).toBe(1200);
		expect(timeIn('1,5', 60)).toBe(1.5);
	});
});
