import { expect, it } from 'vitest';
import { dayIsOver, isOld, OLD_MS } from './fresh';

it('a page left open for more than a minute is old', () => {
	expect(isOld(1_000, 1_000 + OLD_MS)).toBe(false);
	expect(isOld(1_000, 1_001 + OLD_MS)).toBe(true);
});

it('a list is over when its day is, by the hour the day starts', () => {
	const at = (t: string) => new Date(`2026-12-26T${t}:00`);
	expect(dayIsOver('2026-12-25', '00:00', at('00:01'))).toBe(true);
	expect(dayIsOver('2026-12-25', '04:00', at('03:59'))).toBe(false);
	expect(dayIsOver('2026-12-25', '04:00', at('04:00'))).toBe(true);
	expect(dayIsOver('2026-12-26', '04:00', at('09:00'))).toBe(false);
	// A clock a little behind the server's never ends a day early or turns it back.
	expect(dayIsOver('2026-12-27', '00:00', at('23:59'))).toBe(false);
});
