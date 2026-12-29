import { describe, expect, it } from 'vitest';
import { cellsOf, cursor, difference, follow, lastText, lighter, oneMore, partsStarted, rowMark, rowName, rowText, rowsName, rowsText, setAround, skippedName, type Field, type LogField, type RowState } from './run';
import { KIND } from '../set-kind';
import { NOTE } from '../row-note';

const weight: Field = { id: 'w', name: 'Weight', type: 'number', unit: 'kg', prefill: 'last', choices: null };
const reps: Field = { id: 'r', name: 'Reps', type: 'count', unit: null, prefill: 'target', times: true, choices: null };
const grip: Field = { id: 'g', name: 'Grip', type: 'choice', unit: null, prefill: 'last', choices: [{ id: 'o', name: 'Overhand' }] };
const fields = [weight, reps, grip];
const row = (w: number | null, r: number | null = 8, o: Partial<RowState> = {}): RowState => ({ done: false, values: { w, r }, ...o });

describe('the open row', () => {
	const places = [
		{ key: 'a', sets: [row(60, 8, { done: true }), row(60)] },
		{ key: 'b', sets: [row(40), row(40)] }
	];
	it('is the first left, in the place you are in before the others', () => {
		expect(cursor(places, null, null)).toEqual({ key: 'a', set: 1 });
		expect(cursor(places, null, 'b')).toEqual({ key: 'b', set: 0 });
	});
	it('is the one chosen while it is there', () => {
		expect(cursor(places, { key: 'a', set: 0 }, 'b')).toEqual({ key: 'a', set: 0 });
		expect(cursor(places, { key: 'a', set: 9 }, 'b')).toEqual({ key: 'b', set: 0 });
	});
	it('goes on elsewhere when the place is done, and is none when all is', () => {
		const done = places.map((p) => ({ ...p, sets: p.sets.map((s) => ({ ...s, done: p.key === 'a' ? true : s.done })) }));
		expect(cursor(done, null, 'a')).toEqual({ key: 'b', set: 0 });
		expect(cursor(done.map((p) => ({ ...p, sets: p.sets.map((s) => ({ ...s, done: true })) })), null, 'a')).toBeNull();
	});
});

describe('rows still to do follow a changed number', () => {
	const base = [row(60), row(60), row(55)];
	it('moves them by as much, from where each started', () => {
		const sets = [row(62.5, 8, { done: true, own: ['w'] }), row(60), row(55)];
		expect(follow(sets, base, 0, fields).map((s) => s.values.w)).toEqual([62.5, 62.5, 57.5]);
	});
	it('moves them again, not on top, when a later row changes', () => {
		const sets = [row(62.5, 8, { done: true, own: ['w'] }), row(65, 8, { own: ['w'] }), row(57.5)];
		expect(follow(sets, base, 1, fields).map((s) => s.values.w)).toEqual([62.5, 65, 60]);
	});
	it('leaves rows done, fields changed by hand, and numbers that start from a target', () => {
		const sets = [row(62.5, 6, { done: true, own: ['w', 'r'] }), row(60, 8, { done: true }), row(50, 8, { own: ['w'] })];
		expect(follow(sets, base, 0, fields)).toEqual(sets);
		expect(follow([row(60, 6, { own: ['r'] }), row(60), row(55)], base, 0, fields).map((s) => s.values.r)).toEqual([6, 8, 8]);
	});
	it('takes the value itself when there is nothing to start from, and never goes under zero', () => {
		expect(follow([row(40, 8, { own: ['w'] }), row(null)], [row(null), row(null)], 0, fields)[1].values.w).toBe(40);
		expect(follow([row(0, 8, { own: ['w'] }), row(5)], [row(20), row(5)], 0, fields)[1].values.w).toBe(0);
	});
	it('moves a weight under zero too: an assisted pull-up with less help', () => {
		expect(follow([row(-15, 8, { own: ['w'] }), row(-20)], [row(-20), row(-20)], 0, fields)[1].values.w).toBe(-15);
		expect(follow([row(-25, 8, { own: ['w'] }), row(0)], [row(-20), row(0)], 0, fields)[1].values.w).toBe(-5);
	});
	it('does nothing when it was not changed by hand', () => {
		const sets = [row(62.5, 8, { done: true }), row(60)];
		expect(follow(sets, base, 0, fields)[1].values.w).toBe(60);
	});
});

describe('what a row says', () => {
	it('joins numbers with × and the rest after them, leaving out what is empty', () => {
		expect(rowText(fields, { w: 62.5, r: 8, g: 'o' })).toBe('62.5 kg × 8 · Overhand');
		expect(rowText(fields, { w: null, r: 8 })).toBe('8');
		expect(rowText(fields, {})).toBe('');
	});
	it('lists the last number while the rest is the same', () => {
		expect(rowsText([weight, reps], [row(60, 8), row(60, 8), row(60, 7)])).toBe('60 kg × 8, 8, 7');
		expect(rowsText([weight, reps], [row(60, 8), row(60, 8)])).toBe('2 × 60 kg × 8');
		expect(rowsText([weight, reps], [row(60, 8), row(62.5, 6)])).toBe('60 kg × 8, 62.5 kg × 6');
	});
	it('names the rows done and the ones passed over', () => {
		const d = { done: true };
		expect(rowsName([row(1, 1, d)], 'set', 'sets')).toBe('Set 1');
		expect(rowsName([row(1, 1, d), row(1, 1, d)], 'set', 'sets')).toBe('Sets 1–2');
		const skip = [row(1, 1, d), row(1), row(1, 1, d)];
		expect(rowsName(skip, 'set', 'sets')).toBe('Sets 1, 3');
		expect(skippedName(skip, 'set')).toBe('set 2 not done');
	});
	it('tells a difference in words', () => {
		expect(difference(62.5, 60, 'kg')).toBe('+2.5 kg');
		expect(difference(7, 8, null)).toBe('−1');
		expect(difference(8, 8, null)).toBe('');
		expect(difference(8, null, null)).toBe('');
	});
});

describe('a row in boxes', () => {
	it('says each value with its unit, or its name where it has none', () => {
		expect(cellsOf(fields, { w: 62.5, r: 8, g: 'o' })).toEqual([
			{ id: 'w', text: '62.5 kg', said: 'Weight, 62.5 kg', blank: false },
			{ id: 'r', text: '8 reps', said: 'Reps, 8', blank: false },
			{ id: 'g', text: 'Overhand', said: 'Grip, Overhand', blank: false }
		]);
		expect(cellsOf([reps], { r: 1 })[0].text).toBe('1 rep');
	});
	it('shows the name of a field that is still empty', () => {
		expect(cellsOf([weight], { w: null })).toEqual([{ id: 'w', text: 'Weight', said: 'Weight, empty', blank: true }]);
	});
});

describe('a drop, straight on from its set', () => {
	const step = (f: Field, n: number): LogField => ({ ...f, step: n, required: false });
	const logged = [step(weight, 2.5), step(reps, 1), step(grip, 1)];
	const part = (kind: string, o: Partial<RowState> = {}, w?: number, r?: number): RowState => ({ done: false, values: { [KIND]: kind, ...(w === undefined ? {} : { w, r }) }, ...o });
	const drop = (w: number, r = 8, o: Partial<RowState> = {}) => part('drop', o, w, r);
	const start = (rows: RowState[], last: RowState[] = []) => partsStarted(rows, last.map((x) => x.values), logged, 'w');

	it('gets lighter by a share, in steps of its own; more help under zero, nothing from nothing', () => {
		expect([lighter(60, 0.8, 2.5), lighter(12, 0.8, 1), lighter(12, 0.8, 2)]).toEqual([47.5, 10, 10]);
		expect([lighter(2, 0.8, 2.5), lighter(5, 0.8, 5), lighter(0, 0.8, 2.5)]).toEqual([0, 0, 0]);
		expect([lighter(-20, 0.8, 5), lighter(-5, 0.8, 5)]).toEqual([-25, -10]);
		expect(lighter(61, 1, 1)).toBe(61);
	});
	it('starts a fifth lighter than the row before it, with its reps', () => {
		const rows = start([row(60, 10), part('drop'), part('drop'), row(60, 10)]);
		expect(rows.map((x) => x.values.w)).toEqual([60, 47.5, 37.5, 60]);
		expect(rows[1].values).toEqual({ [KIND]: 'drop', w: 47.5, r: 10 });
	});
	it('starts at what it was last time, at this set or else at another, as long as that is lighter', () => {
		const last = [row(60, 10), drop(40, 12), row(60, 9)];
		expect(start([row(60, 10), part('drop')], last)[1].values).toMatchObject({ w: 40, r: 12 });
		expect(start([row(60, 10), row(60, 9), part('drop')], last)[2].values).toMatchObject({ w: 40, r: 12 });
		// What was dropped to today comes before what it was at another set last time.
		expect(start([row(60, 10), drop(45, 9, { done: true }), row(60, 9), part('drop')], last)[3].values).toMatchObject({ w: 45, r: 9 });
		expect(start([row(40, 10), part('drop')], last)[1].values).toMatchObject({ w: 32.5, r: 10 });
	});
	it('starts anew when its set changes, and keeps what was typed into it', () => {
		const rows = start([row(60, 10), part('drop')]);
		rows[0].values.w = 80;
		expect(start(rows)[1].values.w).toBe(65);
		rows[1] = { ...rows[1], values: { ...rows[1].values, w: 50, [NOTE]: 'easy' }, own: ['w'] };
		expect(start(rows)[1].values).toMatchObject({ w: 50, [NOTE]: 'easy' });
		expect(start([row(60, 10), drop(20, 5, { done: true })])[1].values).toMatchObject({ w: 20, r: 5 });
	});
	it('after a short pause keeps the weight and does fewer', () => {
		expect(start([row(60, 10), part('pause')])[1].values).toMatchObject({ w: 60, r: 4 });
		expect(start([row(60, 10), part('pause')], [row(50, 9), part('pause', {}, 50, 5)])[1].values).toMatchObject({ w: 60, r: 5 });
	});
	it('neither moves the sets after it nor is moved with them', () => {
		const base = [row(60), row(60)];
		const dropped = [row(60, 8, { done: true }), drop(40, 8, { done: true, own: ['w'] }), row(60)];
		expect(follow(dropped, base, 1, fields)).toEqual(dropped);
		const heavier = [row(65, 8, { done: true, own: ['w'] }), drop(40), row(60)];
		expect(follow(heavier, base, 0, fields).map((s) => s.values.w)).toEqual([65, 40, 65]);
	});
	it('stands under its set, and leaves with it', () => {
		const rows = [row(60, 8, { done: true }), row(60, 8, { done: true }), drop(47.5, 6, { done: true }), row(60)];
		expect(rows.map((_, k) => rowMark(rows, k))).toEqual(['1', '2', '↓', '3']);
		expect(rowName(rows, 2, 'set')).toBe('set 2, drop');
		expect([setAround(rows, 1), setAround(rows, 2), setAround(rows, 3)]).toEqual([[1, 2], [1, 2], [3, 3]]);
		expect(rowsText([weight, reps], rows.slice(0, 3))).toBe('60 kg × 8, 60 kg × 8 ↓ 47.5 kg × 6');
		expect(rowsName(rows.slice(0, 3), 'set', 'sets')).toBe('Sets 1–2');
		expect(oneMore([row(60, 8), drop(47.5, 6)])).toEqual(row(60, 8));
	});
	it('is said with its set as what that was last time', () => {
		const last = [row(60, 8), drop(47.5, 6), row(55, 8)].map((x) => x.values);
		expect(lastText([weight, reps], [row(60), row(60)], 0, last)).toBe('60 kg × 8 ↓ 47.5 kg × 6');
		expect(lastText([weight, reps], [row(60), row(60)], 1, last)).toBe('55 kg × 8');
		expect(lastText([weight, reps], [row(60), drop(50)], 1, last)).toBe('47.5 kg × 6');
	});
});
