import { describe, expect, it } from 'vitest';
import { fitsNote, lastNote, NOTE, NOTE_MOST, noteOf, withNote, withoutNote } from './row-note';

const row = (note?: string) => ({ kg: 60, reps: 8, ...(note === undefined ? {} : { [NOTE]: note }) });

describe('a note on a row', () => {
	it('is read without the space round it, and is nothing where there is none', () => {
		expect(noteOf(row(' left heel came up \n'))).toBe('left heel came up');
		expect([noteOf(row()), noteOf(row('  ')), noteOf({ [NOTE]: 3 }), noteOf(undefined)]).toEqual(['', '', '', '']);
	});
	it('is put on, changed and taken away without touching the values', () => {
		expect(withNote(row(), ' seat at 4 ')).toEqual(row('seat at 4'));
		expect(withNote(row('seat at 4'), 'seat at 5')).toEqual(row('seat at 5'));
		expect(withNote(row('seat at 4'), ' ')).toEqual(row());
		expect(withoutNote(row('seat at 4'))).toEqual(row());
		expect(noteOf(withNote(row(), 'x'.repeat(NOTE_MOST + 9)))).toHaveLength(NOTE_MOST);
	});
	it('is refused when it is no text, or longer than a note', () => {
		expect([row(), row('fine'), row('x'.repeat(NOTE_MOST))].every(fitsNote)).toBe(true);
		expect([{ [NOTE]: 3 }, { [NOTE]: null }, row('x'.repeat(NOTE_MOST + 1))].some(fitsNote)).toBe(false);
	});
	it('comes back at the same row, and those of the rows there are no more at the last one', () => {
		const last = [row('slow down'), row(), row('go heavier next time')];
		expect([0, 1, 2].map((k) => lastNote(last, k, 3))).toEqual(['slow down', '', 'go heavier next time']);
		expect([0, 1].map((k) => lastNote(last, k, 2))).toEqual(['slow down', 'go heavier next time']);
		expect(lastNote(last, 0, 1)).toBe('slow down · go heavier next time');
		expect(lastNote(last, 3, 4)).toBe('');
	});
});
