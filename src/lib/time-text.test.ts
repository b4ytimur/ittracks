import { describe, expect, it } from 'vitest';
import { readerFor, timeIn } from './time-text';
import { STARTER, unitTable, STARTER_KINDS } from './units';

describe('timeIn', () => {
	it('reads clocks into minutes', () => {
		expect(['36:45', '37:30', '1:02:30', '37.5', '40 min 15 s', '1 h 2 min 30 s', '2m30s', '36,75'].map((t) => timeIn(t, 1))).toEqual([36.75, 37.5, 62.5, 37.5, 40.25, 62.5, 2.5, 36.75]);
	});
	it('reads clocks into seconds and hours', () => {
		expect([timeIn('1:52', 1 / 60), timeIn('112', 1 / 60), timeIn('2 min', 1 / 60)]).toEqual([112, 112, 120]);
		expect([timeIn('1:30', 60), timeIn('1:30:00', 60), timeIn('90 min', 60), timeIn('1.5', 60)]).toEqual([1.5, 1.5, 1.5, 1.5]);
	});
	it('refuses what is not a time', () => {
		expect(['36:4', '1:75', '36:45x', 'soon', '', 'no', '1:2:3'].map((t) => timeIn(t, 1))).toEqual([null, null, null, null, null, null, null]);
	});
});

describe('readerFor', () => {
	it('reads times for time units and their other words only', () => {
		expect(readerFor('min', STARTER)?.('36:45')).toBe(36.75);
		expect(readerFor('Minutes', STARTER)?.('36:45')).toBe(36.75);
		expect(readerFor('s', STARTER)?.('1:52')).toBe(112);
		expect(readerFor('kg', STARTER)).toBeUndefined();
		expect(readerFor('', STARTER)).toBeUndefined();
		expect(readerFor('min', unitTable(STARTER_KINDS))?.('1:02:30')).toBe(62.5);
	});
});
