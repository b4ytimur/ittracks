import { afterEach, describe, expect, it, vi } from 'vitest';
import { asksEarly, dayOrder, inRange, isEarly, logicalDate, rangeAt, timeIn, todayIn } from './day';

describe('day start', () => {
	it('counts the small hours as the day before', () => {
		expect(logicalDate('2026-11-21', '01:30', '04:00')).toBe('2026-11-20');
		expect(logicalDate('2026-11-21', '04:00', '04:00')).toBe('2026-11-21');
		expect(logicalDate('2026-11-21', '00:10')).toBe('2026-11-21');
	});
	it('crosses month and year ends', () => {
		expect(logicalDate('2027-01-01', '02:00', '03:00')).toBe('2026-12-31');
	});
	it('sorts by the order the day is lived', () => {
		expect(dayOrder('23:00', '04:00')).toBeLessThan(dayOrder('01:00', '04:00'));
		expect(dayOrder('05:00', '04:00')).toBeLessThan(dayOrder('23:00', '04:00'));
	});
});

describe('the time and the day in a time zone', () => {
	const summer = new Date('2026-07-01T22:30:00Z');
	const winter = new Date('2026-12-01T22:30:00Z');
	const TZ = process.env.TZ;
	afterEach(() => {
		vi.restoreAllMocks();
		if (TZ === undefined) delete process.env.TZ;
		else process.env.TZ = TZ;
	});
	it('is what a clock there shows, each zone its own', () => {
		for (let i = 0; i < 2; i++) {
			expect(['Europe/Berlin', 'Asia/Tokyo', 'UTC'].map((zone) => timeIn(zone, summer))).toEqual(['00:30', '07:30', '22:30']);
			expect(['Europe/Berlin', 'America/New_York'].map((zone) => timeIn(zone, winter))).toEqual(['23:30', '17:30']);
			expect(['Europe/Berlin', 'UTC'].map((zone) => todayIn(zone, '00:00', summer))).toEqual(['2026-07-02', '2026-07-01']);
			expect(todayIn('Europe/Berlin', '04:00', summer)).toBe('2026-07-01');
			expect([timeIn('Nowhere/Here', summer), todayIn('Nowhere/Here', '00:00', summer)]).toEqual(['22:30', '2026-07-01']);
		}
	});
	it('makes the clock of a zone once, however many logs are asked about', () => {
		const made = vi.spyOn(Intl, 'DateTimeFormat');
		for (let i = 0; i < 100; i++) todayIn('Pacific/Auckland', '04:00', new Date(summer.getTime() + i * 60_000));
		expect(made).toHaveBeenCalledTimes(2);
	});
	it("goes by this device's own zone when none is named, also after it changed", () => {
		process.env.TZ = 'Asia/Tokyo';
		expect([timeIn(undefined, summer), todayIn(undefined, '00:00', summer)]).toEqual(['07:30', '2026-07-02']);
		process.env.TZ = 'America/New_York';
		expect([timeIn(undefined, summer), todayIn(undefined, '00:00', summer)]).toEqual(['18:30', '2026-07-01']);
	});
});

describe('named ranges', () => {
	const ranges = [
		{ name: 'Morning', start: '05:00', end: '11:00' },
		{ name: 'Night', start: '22:00', end: '05:00' }
	];
	it('finds the range a time is in, wrapping past midnight', () => {
		expect(rangeAt(ranges, '06:00')?.name).toBe('Morning');
		expect(rangeAt(ranges, '23:30')?.name).toBe('Night');
		expect(rangeAt(ranges, '02:00')?.name).toBe('Night');
		expect(rangeAt(ranges, '12:00')).toBeNull();
	});
	it('treats the end as exclusive', () => {
		expect(inRange(ranges[0], '11:00')).toBe(false);
		expect(inRange(ranges[1], '05:00')).toBe(false);
	});
});

import { awayAsPauses, backFrom, goneFrom, isPaused, pauseOn } from './pause';

describe('pauses', () => {
	const pauses = [
		{ habitId: 'gym', start: '2026-12-01', end: '2026-12-03' },
		{ habitId: null, start: '2026-12-24', end: '2026-12-26' }
	];
	it('covers inclusive dates for one habit', () => {
		expect(isPaused(pauses, 'gym', '2026-12-01')).toBe(true);
		expect(isPaused(pauses, 'gym', '2026-12-03')).toBe(true);
		expect(isPaused(pauses, 'gym', '2026-12-04')).toBe(false);
		expect(isPaused(pauses, 'read', '2026-12-02')).toBe(false);
	});
	it('a vacation pauses every habit', () => {
		expect(pauseOn(pauses, 'read', '2026-12-25')?.end).toBe('2026-12-26');
	});
	it('of two that cover a day, the one that ends last says until when', () => {
		const longer = { habitId: 'read', start: '2026-12-25', end: '2026-12-30' };
		expect(pauseOn([...pauses, longer], 'read', '2026-12-25')).toBe(longer);
		expect(pauseOn([longer, ...pauses], 'read', '2026-12-25')).toBe(longer);
	});
	it('days in the archive count as one, from the day it went in to the day before it came back', () => {
		const once = backFrom(goneFrom(null, '2026-12-01'), '2026-12-04');
		expect(once).toEqual([{ from: '2026-12-01', until: '2026-12-03' }]);
		const again = goneFrom(once, '2026-12-10');
		expect(['2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04', '2026-12-10', '2027-12-10'].map((d) => isPaused(awayAsPauses('gym', again), 'gym', d))).toEqual([false, true, true, false, true, true]);
		expect(isPaused(awayAsPauses('gym', again), 'read', '2026-12-01')).toBe(false);
	});
	it('a habit that comes back the day it went was never away', () => {
		expect(backFrom(goneFrom(null, '2026-12-01'), '2026-12-01')).toBeNull();
	});
});

describe('a habit that asks before an early log', () => {
	const ranges = [{ name: 'Evening', start: '17:00', end: '22:00' }];
	const cue = (time: string | null, askEarly: number | null = 2, range: string | null = null) => ({ cue: { time, range, askEarly } });
	const none = () => null;

	it('asks more than its hours before its time, and not from then on', () => {
		const asks = asksEarly(cue('20:00'), none, ranges);
		expect(asks).toEqual({ at: '20:00', part: null, hours: 2, dayStart: '00:00' });
		expect(['08:12', '17:59', '18:00', '20:00', '23:30'].map((now) => isEarly(asks, now))).toEqual([true, true, false, false, false]);
	});

	it('goes by the day it is logged on, which can start after midnight', () => {
		// 00:30 is still the evening before: the dose of 22:00 is late, not early.
		expect(isEarly(asksEarly(cue('22:00'), none, ranges, '04:00'), '00:30')).toBe(false);
		// With the day starting at midnight it is the next day's dose.
		expect(isEarly(asksEarly(cue('22:00'), none, ranges), '00:30')).toBe(true);
	});

	it('takes a part of the day from its start, and says its name', () => {
		expect(asksEarly(cue(null, 3, 'Evening'), none, ranges)).toEqual({ at: '17:00', part: 'Evening', hours: 3, dayStart: '00:00' });
		expect(asksEarly(cue(null, 3, 'Gone'), none, ranges)).toBeNull();
	});

	it('is off until it is turned on', () => {
		expect(asksEarly(cue('20:00', null), none, ranges)).toBeNull();
		expect(isEarly(null, '08:00')).toBe(false);
	});

	it('without a time of its own goes by what it is in; with one, by itself', () => {
		const above = (id: string) => (id === 'evening' ? { ...cue('20:00'), parentId: null } : null);
		expect(asksEarly({ cue: null, parentId: 'evening' }, above, ranges)?.at).toBe('20:00');
		expect(asksEarly({ ...cue('09:00', null), parentId: 'evening' }, above, ranges)).toBeNull();
	});
});
