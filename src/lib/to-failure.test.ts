import { describe, expect, it } from 'vitest';
import { asPlan, NOTE } from './row-note';
import { FAILURE, failedOf, fitsFailure, withFailed, withFailure } from './to-failure';

describe('a set that went to failure', () => {
	const row = { kg: 12, [FAILURE]: true };
	it('says so, until it is taken back', () => {
		expect(withFailure({ kg: 12 }, true)).toEqual(row);
		expect(withFailure(row, false)).toEqual({ kg: 12 });
		expect([failedOf(row), failedOf({ kg: 12 }), failedOf(undefined)]).toEqual([true, false, false]);
		expect([withFailed('12 kg × 10', row), withFailed('12 kg × 10', {}), withFailed('', row)]).toEqual(['12 kg × 10 to failure', '12 kg × 10', 'to failure']);
	});
	it('is taken by a server as that alone', () => {
		expect([{}, row].every(fitsFailure)).toBe(true);
		expect([{ [FAILURE]: false }, { [FAILURE]: 'yes' }].some(fitsFailure)).toBe(false);
	});
	it('is how it went, not what another row takes from it', () => {
		expect(asPlan({ ...row, [NOTE]: 'Slow' })).toEqual({ kg: 12 });
	});
});
