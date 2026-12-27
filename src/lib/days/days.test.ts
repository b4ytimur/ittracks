import { describe, expect, it } from 'vitest';
import { addMonths, canStep, dayRange, historyHref, isoWeek, markOf, monthEnd, monthWeeks, showsNow, spanOf, statusCount, stepOf, total, wordsOf } from './days';

const today = '2026-11-26';
describe('the days block', () => {
	it('numbers weeks the ISO way', () => {
		expect(isoWeek(today)).toBe(48);
		expect(isoWeek('2025-12-29')).toBe(1);
		expect(isoWeek('2027-01-01')).toBe(53);
		expect(isoWeek('2026-01-04')).toBe(1);
	});
	it('spans a week, seven days, a month and the last 12 months', () => {
		expect(spanOf('week', today, today)).toEqual(['2026-11-23', '2026-11-29']);
		expect(spanOf('seven', today, today)).toEqual(['2026-11-20', '2026-11-26']);
		expect(spanOf('month', '2026-02-10', today)).toEqual(['2026-02-01', '2026-02-28']);
		expect(spanOf('year', '2026-03-03', today)).toEqual(['2025-12-01', '2026-11-29']);
	});
	it('steps a month across the year and stops seven days at today', () => {
		expect(addMonths('2026-12-15', 1)).toBe('2027-01-01');
		expect(addMonths('2026-01-15', -1)).toBe('2025-12-01');
		expect(monthEnd('2028-02-03')).toBe('2028-02-29');
		expect(stepOf('seven', '2026-11-22', 1, today)).toBe(today);
		expect(stepOf('week', today, -1, today)).toBe('2026-11-19');
	});
	it('goes no further than today or the first day', () => {
		expect(canStep('week', today, 1, today, '2026-01-12')).toBe(false);
		expect(canStep('week', '2026-11-19', 1, today, '2026-01-12')).toBe(true);
		expect(canStep('week', '2026-01-14', -1, today, '2026-01-12')).toBe(false);
		expect(canStep('month', '2026-01-14', -1, today, '2026-01-12')).toBe(false);
		expect(canStep('month', '2026-02-14', -1, today, '2026-01-12')).toBe(true);
		expect(canStep('year', '2025-12-03', -1, today, '2025-01-01')).toBe(false);
		expect(canStep('week', today, -1, today, null)).toBe(false);
	});
	it('rows a month by its weeks: November 2026 has six', () => {
		expect(monthWeeks(today)).toEqual(['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
	});
	it('marks a day the way the strips do', () => {
		expect(markOf('2026-11-27', [0, 0], today, '2026-01-01')).toBe('future');
		expect(markOf('2025-12-31', [1, 1], today, '2026-01-01')).toBe('before');
		expect(markOf('2026-11-25', [0, 2], today, '2026-01-01')).toBe('missed');
		expect(markOf(today, [0, 3], today, '2026-01-01')).toBe('due');
		expect(markOf('2026-11-24', [1, 2], today, '2026-01-01')).toBe('partial');
		expect(markOf('2026-11-22', [0, 0], today, '2026-01-01')).toBe('rest');
		expect(wordsOf('missed', [0, 2])).toBe('0 of 2 done');
		expect(total(['a', 'b', 'c'], (d) => (d === 'c' ? undefined : [1, 2]))).toEqual([2, 4]);
	});
	it('shows now: the seven days to the day the page is on, so the way back is gone there', () => {
		expect(showsNow('seven', today, today)).toBe(true);
		expect(showsNow('seven', '2026-11-25', today, '2026-11-25')).toBe(true);
		expect(showsNow('seven', '2026-11-18', today, '2026-11-25')).toBe(false);
		expect(showsNow('seven', '2026-11-25', today)).toBe(false);
		expect(showsNow('week', '2026-11-29', today)).toBe(true);
		expect(showsNow('month', '2026-11-02', today)).toBe(true);
		expect(showsNow('month', '2026-10-31', today)).toBe(false);
		expect(showsNow('year', '2026-11-24', today)).toBe(true);
		expect(showsNow('year', '2026-11-19', today)).toBe(false);
	});
	it("counts today as the server counts a day: a skip is neither done nor due", () => {
		expect(statusCount(['done', 'skipped'])).toEqual([1, 1]);
		expect(statusCount(['due', 'skipped'])).toEqual([0, 1]);
		expect(statusCount(['done', 'due', 'missed'])).toEqual([1, 3]);
	});
	it('sends a day to the list only where the list draws it', () => {
		const older = (n: number) => `/history?days=${n}`;
		const listed = new Set(['2026-11-25']);
		expect(historyHref('2026-11-25', today, listed, 90, true, older)).toBe('#d-2026-11-25');
		// Nothing logged today: the list has no today, so today goes to Today.
		expect(historyHref(today, today, listed, 90, true, older)).toBe('/');
		// A day to come is looked at in Look ahead.
		expect(historyHref('2026-11-28', today, listed, 90, false, older)).toBe('/ahead?day=2026-11-28');
		// Within the list's days but not drawn (filtered out, or nothing logged): its page.
		expect(historyHref('2026-11-24', today, listed, 90, true, older)).toBe('/?day=2026-11-24');
		// Older than the list goes: the list loaded back to it.
		expect(historyHref('2026-08-01', today, listed, 90, true, older)).toBe('/history?days=118#d-2026-08-01');
		expect(historyHref('2026-08-01', today, listed, 90, false, older)).toBe('/?day=2026-08-01');
	});
});

describe('dayRange', () => {
	const DM = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short' });
	const GB = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
	it('joins days of one month with a bare en dash, whatever ICU spaces it with', () => {
		expect(dayRange(DM, '2026-12-14', '2026-12-20')).toBe('Dec 14–20');
		expect(dayRange(GB, '2026-11-23', '2026-11-29')).toBe('23–29 Nov');
	});
	it('spaces the dash across months and years', () => {
		expect(dayRange(DM, '2026-11-30', '2026-12-06')).toBe('Nov 30 – Dec 6');
		expect(dayRange(GB, '2026-12-28', '2027-01-03')).toBe('28 Dec 2026 – 3 Jan 2027');
	});
	it('names one day once', () => {
		expect(dayRange(DM, '2026-12-14', '2026-12-14')).toBe('Dec 14');
	});
});
