// The time of day Stats has a log at: when it was finished, unless that was on another day than the one it counts for.
import { expect, it } from 'vitest';
import { clockOf } from './stats';

const at = (iso: string) => new Date(iso);

it('is the time it was finished where the person is', () => {
	expect(clockOf(at('2026-12-01T21:05:00Z'), '2026-12-01', 'Europe/Berlin')).toBe('22:05');
	expect(clockOf(at('2026-12-01T23:30:00Z'), '2026-12-02', 'Europe/Berlin')).toBe('00:30');
	expect(clockOf(null, '2026-12-01', 'Europe/Berlin')).toBeNull();
});

it('is unknown for a day logged later', () => {
	expect(clockOf(at('2026-12-01T23:30:00Z'), '2026-12-01', 'Europe/Berlin')).toBeNull();
	expect(clockOf(at('2026-12-05T09:00:00Z'), '2026-12-01', 'UTC')).toBeNull();
});

it('counts the small hours as the day before until the day starts', () => {
	expect(clockOf(at('2026-12-02T01:15:00Z'), '2026-12-01', 'UTC', '04:00')).toBe('01:15');
	expect(clockOf(at('2026-12-02T01:15:00Z'), '2026-12-02', 'UTC', '04:00')).toBeNull();
});
