// A reload is the same visit: the page just left keeps its turn (the same wordings and examples) and its quiet (no hint
// after a Got it), while any other page opened is the next turn after the one shown last.
import { describe, expect, it } from 'vitest';
import { leftValue, readLeft, turnOf } from './turn-cookie';

describe('the turn of a page opened', () => {
	const left = { at: '/stats?board=b1', turn: 17, quiet: true };
	it('a reload of the page just left keeps its turn and its quiet', () => {
		expect(turnOf(12, left, true, '/stats?board=b1')).toEqual({ turn: 17, quiet: true });
	});
	it('another page is the next turn after the one shown last, with its hints', () => {
		expect(turnOf(12, left, true, '/stats?board=b2')).toEqual({ turn: 18, quiet: false });
		expect(turnOf(30, left, true, '/habits')).toEqual({ turn: 31, quiet: false });
		expect(turnOf(12, null, true, '/habits')).toEqual({ turn: 13, quiet: false });
	});
	it("a data request keeps the count and isn't quiet", () => {
		expect(turnOf(12, left, false, '/stats?board=b1')).toEqual({ turn: 12, quiet: false });
	});
	it('wraps', () => {
		expect(turnOf(999_999, null, true, '/')).toEqual({ turn: 0, quiet: false });
	});
});

describe('the page left, as the cookie carries it', () => {
	it('reads back what the browser wrote', () => {
		const l = { at: '/?day=2026-12-01', turn: 4, quiet: false };
		expect(readLeft(decodeURIComponent(leftValue(l)))).toEqual(l);
	});
	it('is nothing when missing or malformed', () => {
		for (const raw of [undefined, '', 'junk', '{}', '{"at":"/","turn":-1}', '{"at":"/","turn":1.5}', 'null']) expect(readLeft(raw)).toBeNull();
	});
});
