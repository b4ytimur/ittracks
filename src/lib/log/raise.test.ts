// What the band says when Today's "raise the targets?" is answered, or isn't.
import { describe, expect, it } from 'vitest';
import { raiseFailed, raiseSaid, raiseUndoRefused } from './raise';

describe('answering a raise', () => {
	it('says what each target became, or that it was raised when there is nothing to list', () => {
		expect(raiseSaid('raise', 'Strong', { lines: ['Push-ups: Reps 10→12', 'Plank: Time 60→66'] })).toBe('Raised the targets of Strong: Push-ups: Reps 10→12; Plank: Time 60→66.');
		expect(raiseSaid('raise', 'Strong')).toBe('Raised the targets of Strong.');
		expect(raiseSaid('raise', 'Strong', { lines: ['Push-ups: Reps 10→12'], left: 1 })).toBe('Raised the targets of Strong: Push-ups: Reps 10→12. The other stays as it is.');
		expect(raiseSaid('raise', 'Strong', { lines: ['Push-ups: Reps 10→12'], left: 2 })).toBe('Raised the targets of Strong: Push-ups: Reps 10→12. The other 2 stay as they are.');
	});
	it('says Not yet keeps them, and when it asks again', () => {
		expect(raiseSaid('notYet', 'Strong', { after: 6 })).toBe('Kept the targets of Strong. It asks again after 6 more times in a row at Target or better.');
		expect(raiseSaid('notYet', 'Strong', { after: 1 })).toBe('Kept the targets of Strong. It asks again after 1 more time in a row at Target or better.');
		expect(raiseSaid('notYet', 'Strong', { after: null })).toBe('Kept the targets of Strong. It asks again after more times in a row at Target or better.');
		expect(raiseSaid('notYet', 'Strong', { after: 6 })).not.toMatch(/days/);
	});
	it('says what failed and how it stands, never asking whether you are online', () => {
		expect(raiseFailed('raise', 'Strong')).toBe('The targets of Strong aren’t raised: ittracks can’t be reached. Try again.');
		expect(raiseFailed('notYet', 'Strong')).toBe('Strong still asks to raise its targets: ittracks can’t be reached. Try again.');
		expect(raiseFailed('raise', 'Strong', 'The targets of Strong aren’t raised: it has no Raise targets line any more.')).toMatch(/no Raise targets line/);
		for (const t of [raiseFailed('raise', 'x'), raiseFailed('notYet', 'x'), raiseUndoRefused('x')]) expect(t).not.toMatch(/online/i);
	});
});
