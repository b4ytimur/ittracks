import { describe, expect, it } from 'vitest';
import { blockOf, focusAt, minutesRun, USUAL, withMinutes } from './timer';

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

describe('what a running timer has to give', () => {
	const at = (mode: 'stopwatch' | 'countdown' | 'focus', more = {}) => ({ mode, startedAt: 0, work: 25, rest: 5, rounds: 4, ...more });
	it('all it ran, a countdown up to its end, a focus block its work alone', () => {
		expect(minutesRun(at('stopwatch'), 20, 90 * 60_000)).toBe(90);
		expect(minutesRun(at('countdown'), 20, 90 * 60_000)).toBe(20);
		expect(minutesRun(at('focus'), null, 32 * 60_000)).toBe(27);
	});
	it('goes onto the field in its own unit', () => {
		expect(withMinutes(10, 12.34)).toBe(22.3);
		expect(withMinutes(1, 30, 1 / 60)).toBe(1.5);
	});
});
