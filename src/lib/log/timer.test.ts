import { expect, it } from 'vitest';
import { blockOf, focusAt, USUAL } from './timer';

it('reads an emptied box as the usual block, so a focus block never ends at once with no time', () => {
	expect(blockOf({ work: null, rest: null, rounds: null })).toEqual(USUAL);
	expect(blockOf({ work: 0, rest: -1, rounds: 0 })).toEqual(USUAL);
	expect(blockOf({ work: 50, rest: 0, rounds: 2.4 })).toEqual({ work: 50, rest: 0, rounds: 2 });
	expect(focusAt({ work: null, rest: 5, rounds: null } as never, 0)).toMatchObject({ finished: false, round: 1, working: true });
});

it('counts only the work minutes of a block', () => {
	const b = { work: 25, rest: 5, rounds: 2 };
	expect(focusAt(b, 10)).toMatchObject({ round: 1, working: true, workDone: 10, phaseLeft: 15 });
	expect(focusAt(b, 27)).toMatchObject({ round: 1, working: false, workDone: 25, phaseLeft: 3 });
	expect(focusAt(b, 40)).toMatchObject({ round: 2, working: true, workDone: 35 });
	expect(focusAt(b, 90)).toMatchObject({ finished: true, workDone: 50 });
});
