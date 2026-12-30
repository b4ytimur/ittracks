import { describe, expect, it } from 'vitest';
import { barsOf, countOf, nextOpen, numberOf, before, skipped, skippedPlace, stepsOf, turnsText, type GuidePlace } from './guide';
import { inOrder, matesOf, pauseBetween, pulled, straightOn, tie, untie, type TurnPlace, type Turns } from './turns';

/** "x" is a set done, "." one to do, "-" a drop still to do, "w" a warm-up; "X" and "O" are the same in superset A. */
const place = (key: string, sets: string, nth = 0, rest = 60): TurnPlace => ({
	key,
	rest: rest ? { seconds: rest, name: 'Rest' } : null,
	rows: [...sets].map((c) => ({ done: c === 'x' || c === 'X', part: c === '-' ? { rest: 0 } : null, lead: c === 'w' ? {} : null, turn: nth && 'XO'.includes(c) ? { group: 'A', nth } : null }))
});
const order = (places: TurnPlace[]) => inOrder(places).map((s) => `${s.key}${s.rows[0] + 1}`).join(' ');
const at = (key: string, row: number) => ({ key, row: row - 1 });

describe('the order of the sets', () => {
	it('is one place after the other', () => {
		expect(order([place('a', '..'), place('b', '..')])).toBe('a1 a2 b1 b2');
	});
	it('is a set of each, round by round, in a superset; the one with more sets ends alone', () => {
		expect(order([place('a', 'OOO', 1), place('b', 'OO', 2), place('c', '.')])).toBe('a1 b1 a2 b2 a3 c1');
		expect(order([place('a', 'OO', 2), place('b', 'OOO', 1)])).toBe('b1 a1 b2 a2 b3');
		expect(order([place('a', 'OO', 1), place('b', 'OO', 2), place('c', 'OO', 3)])).toBe('a1 b1 c1 a2 b2 c2');
	});
	it('starts from where it was made up', () => {
		expect(order([place('a', 'xOO', 1), place('b', 'OOO', 2)])).toBe('a1 a2 b1 a3 b2 b3');
	});
	it('has the warm-ups of all of them first, with a rest after each', () => {
		const places = [place('a', 'wOO', 1), place('b', 'wOO', 2, 90)];
		expect(order(places)).toBe('a1 b1 a2 b2 a3 b3');
		expect(pauseBetween(places, at('a', 1), at('b', 1))?.seconds).toBe(60);
		expect(pauseBetween(places, at('a', 2), at('b', 2))).toBeNull();
		expect(straightOn(places, at('a', 2))).toBe(false);
	});
	it('stands where the first of them does, also with another between', () => {
		const places = [place('a', 'OO', 1), place('b', '..'), place('c', 'OO', 2)];
		expect(order(places)).toBe('a1 c1 a2 c2 b1 b2');
		expect(pulled(places).map((p) => p.key)).toEqual(['a', 'c', 'b']);
	});
	it('is none of one alone: its partner gone, or taken out of it', () => {
		const places = [place('a', 'OO', 1), place('b', 'X.', 2)];
		expect(order(places)).toBe('a1 a2 b1 b2');
		expect([matesOf(places, 'a'), matesOf([place('a', 'OO', 1), place('b', 'OO', 2)], 'b').map((p) => p.key)]).toEqual([[], ['a', 'b']]);
	});
	it('keeps a drop with its set', () => {
		expect(stepsOf([place('a', 'O-O', 1), place('b', 'OO', 2)]).map((s) => `${s.key}${s.row + 1}`)).toEqual(['a1', 'a2', 'b1', 'a3', 'b2']);
	});
});

describe('a superset, step by step', () => {
	const places = [place('a', 'XOO', 1, 90), place('b', 'OOO', 2, 45), place('c', '..')];
	it('goes from one to the other and round again', () => {
		expect(nextOpen(places, at('a', 1))).toEqual(at('b', 1));
		expect(nextOpen(places, at('b', 1))).toEqual(at('a', 2));
		expect(before(places, at('a', 2))).toEqual(at('b', 1));
		expect(skipped(places, at('b', 1))).toEqual(at('a', 2));
		// The rest of one left out: the other goes on.
		expect(skippedPlace(places, at('a', 2))).toEqual(at('b', 2));
	});
	it('rests after the round, for the longest of their rests', () => {
		expect(pauseBetween(places, at('a', 1), at('b', 1))).toBeNull();
		expect(pauseBetween(places, at('b', 1), at('a', 2))?.seconds).toBe(90);
		expect(pauseBetween(places, at('b', 3), at('c', 1))?.seconds).toBe(90);
		expect(pauseBetween(places, at('c', 1), at('c', 2))?.seconds).toBe(60);
	});
	it('gives the one that ends alone its own rest', () => {
		const uneven = [place('a', 'OO', 1, 90), place('b', 'OOOO', 2, 45)];
		expect(pauseBetween(uneven, at('b', 3), at('b', 4))?.seconds).toBe(45);
		expect(pauseBetween([place('a', 'OO', 1, 0), place('b', 'OO', 2, 0)], at('b', 1), at('a', 2))).toBeNull();
	});
	it('goes straight on to a drop first, then to the other', () => {
		const dropped = [place('a', 'X-O', 1), place('b', 'OO', 2)];
		expect(nextOpen(dropped, at('a', 1))).toEqual(at('a', 2));
		expect(pauseBetween(dropped, at('a', 1), at('a', 2))).toBeNull();
		expect(pauseBetween(dropped, at('a', 2), at('b', 1))).toBeNull();
	});
	it('says what comes straight on, and with whom', () => {
		expect([straightOn(places, at('b', 1)), straightOn(places, at('a', 2)), straightOn(places, at('c', 1))]).toEqual([true, false, false]);
		// The one before it left out: nothing to go on from.
		expect(straightOn([place('a', 'OO', 1), place('b', 'OO', 2)], at('b', 1))).toBe(false);
		const shown = [place('a', 'xXOO', 1), place('b', 'OO', 2), place('c', 'OO', 3)].map((p) => ({ ...p, name: p.key.toUpperCase() })) as unknown as GuidePlace[];
		expect(turnsText(shown, 'a')).toBe('Superset with B and C');
		// Set 1 was before it, and set 4 has nobody left to take turns with.
		expect([1, 2, 4].map((n) => turnsText(shown, 'a', at('a', n)))).toEqual(['', 'Superset with B and C', '']);
	});
	it('counts and draws its rounds as they come', () => {
		const shown = places as unknown as GuidePlace[];
		expect([numberOf(shown, at('b', 1)), numberOf(shown, at('a', 2)), numberOf(shown, at('c', 1))]).toEqual([2, 3, 7]);
		expect(countOf(shown)).toEqual({ all: 8, done: 1, left: 7 });
		expect(barsOf(shown).map((b) => b.bars.map((x) => x.map((s) => `${s.key}${s.row + 1}`).join('+')))).toEqual([['a1+b1', 'a2+b2', 'a3+b3'], ['c1', 'c2']]);
	});
});

describe('made up and undone', () => {
	const none: Turns = { a: null, b: null, c: null, d: null };
	const said = (t: Turns) => Object.entries(t).map(([k, x]) => (x ? `${k}:${x.group}${x.nth}` : k)).join(' ');
	it('starts with the one it is made up on, wherever that stands', () => {
		expect(said(tie(none, 'c', ['a']))).toBe('a:A2 b c:A1 d');
	});
	it('takes a third, from any of those in it, and one out of another superset', () => {
		const two = tie(none, 'a', ['b']);
		expect(said(tie(two, 'b', ['c']))).toBe('a:A1 b:A2 c:A3 d');
		const both = tie(two, 'c', ['d']);
		expect(said(both)).toBe('a:A1 b:A2 c:B1 d:B2');
		// Who is left alone by it takes no turns.
		expect(said(tie(both, 'a', ['c']))).toBe('a:A1 b:A2 c:A3 d');
	});
	it('takes a letter no set done before has', () => {
		expect(said(tie(none, 'a', ['b'], ['A', 'B']))).toBe('a:C1 b:C2 c d');
	});
	it('lets one out, and is none with one left', () => {
		const three = tie(none, 'a', ['b', 'c']);
		expect(said(untie(three, 'a'))).toBe('a b:A1 c:A2 d');
		expect(said(untie(untie(three, 'a'), 'c'))).toBe('a b c d');
		expect(untie(none, 'a')).toBe(none);
	});
	it('makes a new one with who is left when the other has none to do', () => {
		expect(said(tie({ a: { group: 'A', nth: 1 }, c: null }, 'a', ['c'], ['A']))).toBe('a:B1 c:B2');
	});
});
