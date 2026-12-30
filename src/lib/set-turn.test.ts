import { describe, expect, it } from 'vitest';
import { KIND } from './set-kind';
import { fitsTurn, freeGroup, TURN, turnHere, turnIn, turnOf, withTurn } from './set-turn';

describe('whose turn a set is', () => {
	it('is read from the row, and only when it is one', () => {
		expect(turnOf({ [TURN]: 'A2' })).toEqual({ group: 'A', nth: 2 });
		expect([turnOf({}), turnOf(undefined), turnOf({ [TURN]: 'a2' }), turnOf({ [TURN]: 'A0' }), turnOf({ [TURN]: 12 })]).toEqual([null, null, null, null, null]);
		expect([fitsTurn({ w: 1 }), fitsTurn({ [TURN]: 'B1' }), fitsTurn({ [TURN]: 'superset' })]).toEqual([true, true, false]);
	});
	it('is put on a row and taken away again', () => {
		const row = withTurn({ w: 20 }, { group: 'A', nth: 1 });
		expect(row).toEqual({ w: 20, [TURN]: 'A1' });
		expect(withTurn(row, null)).toEqual({ w: 20 });
		expect([turnIn(row), turnIn({ w: 20 }), turnIn({ [TURN]: 'nonsense' })]).toEqual([{ [TURN]: 'A1' }, {}, {}]);
	});
	it('is what the last set of a place says, whatever hangs on it', () => {
		expect(turnHere([{ w: 1 }, { [TURN]: 'A1' }, { [KIND]: 'drop' }])).toEqual({ group: 'A', nth: 1 });
		expect([turnHere([{ [TURN]: 'A1' }, { w: 1 }]), turnHere([])]).toEqual([null, null]);
	});
	it('takes a letter no other superset has', () => {
		expect([freeGroup([]), freeGroup(['A', 'C'])]).toEqual(['A', 'B']);
	});
});
