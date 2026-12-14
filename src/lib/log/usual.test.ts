import { describe, expect, it } from 'vitest';
import { usualWay } from './usual';

describe('the usual way to log a habit with Tasks', () => {
	it('copies the last log, or opens the log before there is one', () => {
		expect(usualWay({ button: null, canRepeat: true })).toBe('same');
		expect(usualWay({ button: null, canRepeat: false })).toBe('log');
	});

	it("is the habit's own pick when it has one", () => {
		expect(usualWay({ button: 'target', canRepeat: true })).toBe('target');
		expect(usualWay({ button: 'log', canRepeat: true })).toBe('log');
		expect(usualWay({ button: 'minimum', canRepeat: true, levels: true })).toBe('minimum');
		expect(usualWay({ button: 'same', canRepeat: true })).toBe('same');
	});

	it('falls back when the pick has nothing to do: Same as last with no last log, Minimum with Levels off', () => {
		expect(usualWay({ button: 'same', canRepeat: false })).toBe('log');
		expect(usualWay({ button: 'minimum', canRepeat: true, levels: false })).toBe('same');
	});

	it('counts a step on a number to reach, unless another button is picked', () => {
		expect(usualWay({ button: null, canRepeat: true, amount: true })).toBe('step');
		expect(usualWay({ button: 'target', canRepeat: true, amount: true })).toBe('target');
		expect(usualWay({ button: 'same', canRepeat: true, amount: true })).toBe('same');
		// A number to reach keeps its step while it is under way; a log of Tasks started on the log screen resumes.
		expect(usualWay({ inProgress: true, button: null, canRepeat: true, amount: true })).toBe('step');
		expect(usualWay({ inProgress: true, button: 'target', canRepeat: true })).toBe('resume');
	});
});
