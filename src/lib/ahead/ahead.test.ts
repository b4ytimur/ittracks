import { describe, expect, it } from 'vitest';
import { aheadHref, anyDaySays, beside, everyDay, ownRows, rowSays } from './ahead';

const today = '2026-12-27';
const row = (habitId: string, more = {}) => ({ habitId, name: habitId, times: [] as string[], variant: null, inside: [], ...more });
const day = (date: string, rows: ReturnType<typeof row>[]) => ({ date, rows, count: rows.length, todos: [] });

describe('look ahead in words', () => {
	it('opens a day to come, not today or a day further than it goes', () => {
		expect(aheadHref('2026-12-28', today)).toBe('/ahead?day=2026-12-28');
		expect([aheadHref(today, today), aheadHref('2026-12-26', today), aheadHref('2027-02-28', today)]).toEqual([null, null, null]);
		expect(beside('2026-12-28', today)).toEqual({ before: { date: today, href: '/' }, after: { date: '2026-12-29', href: '/ahead?day=2026-12-29' } });
		expect(beside('2027-02-27', today).after).toBeNull();
	});
	it('says once what every day has alike, and a changing Variant on its day', () => {
		const days = [day('2026-12-28', [row('Water'), row('Gym', { variant: 'Upper' })]), day('2026-12-29', [row('Water'), row('Gym', { variant: 'Lower' }), row('Read')])];
		const daily = everyDay(days);
		expect(daily.map((r) => r.habitId)).toEqual(['Water']);
		expect(days.map((d) => ownRows(d, daily).map((r) => r.habitId))).toEqual([['Gym'], ['Gym', 'Read']]);
		expect(everyDay(days.slice(0, 1))).toEqual([]);
	});
	it('says when, which and what is inside', () => {
		expect(rowSays(row('Morning', { times: ['07:00', '20:00'], variant: 'Short', inside: ['Stretch', 'Gym (Upper)'] }))).toBe('07:00 and 20:00 · Short · Stretch, Gym (Upper)');
		expect(rowSays(row('Water'))).toBe('');
		expect(anyDaySays({ habitId: 'r', name: 'Run', times: 3, period: 'week', left: 1 })).toBe('3 times a week, 1 more this week');
		expect(anyDaySays({ habitId: 'r', name: 'Run', times: 1, period: 'month', left: 0 })).toBe('once a month, done for this month');
	});
});
