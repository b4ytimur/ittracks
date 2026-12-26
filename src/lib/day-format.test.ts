import { afterEach, describe, expect, it, vi } from 'vitest';
import { dayFormat, numberFormat } from './day-format';

afterEach(() => vi.restoreAllMocks());

describe('dayFormat', () => {
	it('writes the day it is given in every time zone', () => {
		const zone = process.env.TZ;
		try {
			for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Europe/Berlin']) {
				process.env.TZ = tz;
				expect(dayFormat({ weekday: 'short', day: 'numeric', month: 'short' }, 'en-GB')('2026-12-26')).toBe(new Date(Date.UTC(2026, 11, 26, 12)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }));
			}
		} finally {
			if (zone === undefined) delete process.env.TZ;
			else process.env.TZ = zone;
		}
	});
	it('makes its format once, and not before it is needed', () => {
		const made = vi.spyOn(Intl, 'DateTimeFormat');
		const say = dayFormat({ month: 'short' });
		expect(made).not.toHaveBeenCalled();
		for (const d of ['2026-01-01', '2026-02-01', '2026-03-01']) say(d);
		expect(made).toHaveBeenCalledTimes(1);
	});
});

it('numberFormat makes its format once', () => {
	const made = vi.spyOn(Intl, 'NumberFormat');
	const say = numberFormat({ maximumFractionDigits: 1 });
	expect([say(1.25), say(2)]).toEqual([(1.25).toLocaleString(undefined, { maximumFractionDigits: 1 }), '2']);
	expect(made).toHaveBeenCalledTimes(1);
});
