import { describe, expect, it } from 'vitest';
import { barSays, BULK, jumpMargin, nextOutOfView, openingButton, rowSeen, takesAnswer } from './catalog';
import { fieldUnit, unitExample, unitNear } from './fields';
import { STARTER } from '#lib/units.ts';

describe('openingButton: the action the bar opens on', () => {
	it("History's days have one action, Skip, so the bar opens on it", () => {
		expect(openingButton('day')).toMatchObject({ id: 'skip', label: 'Skip', action: 'skip' });
	});
	it('habits and Tasks have several, so the bar waits for a pick', () => {
		expect(openingButton('habit')).toBeNull();
		expect(openingButton('task')).toBeNull();
	});
});

describe('takesAnswer: what the bar does with an answer when ticks changed while it was away', () => {
	it('drops a preview something newer was asked after', () => {
		expect(takesAnswer(false, 1, 2)).toBe(false);
		expect(takesAnswer(false, 2, 2)).toBe(true);
	});
	it("always takes an apply's, so the bar closes, the rows refresh and its Undo shows", () => {
		expect(takesAnswer(true, 1, 3)).toBe(true);
	});
});

describe('barSays: the bar’s status line', () => {
	const base = { error: '', applying: false, filled: true, preview: null, left: 0 };
	it('says Applying… while an apply is away, even after a newer preview came back or was dropped', () => {
		expect(barSays({ ...base, applying: true })).toBe('Applying…');
		expect(barSays({ ...base, applying: true, preview: { count: 3, notes: [] } })).toBe('Applying…');
	});
	it('checks while a preview is away, or asks for what the form still needs', () => {
		expect(barSays(base)).toBe('Checking…');
		expect(barSays({ ...base, filled: false })).toBe('Fill in what it needs to see what changes.');
	});
	it('says what the preview found, with what stays and its notes', () => {
		expect(barSays({ ...base, preview: { count: 1, notes: [] } })).toBe('1 will change.');
		expect(barSays({ ...base, preview: { count: 3, notes: ['Days after today are left out.'] }, left: 1 })).toBe('3 will change, 1 will stay as it is. Days after today are left out.');
		expect(barSays({ ...base, preview: { count: 0, notes: [] } })).toBe('Nothing would change.');
	});
	it('puts an error first', () => {
		expect(barSays({ ...base, applying: true, error: 'Couldn’t reach the server.' })).toBe('Couldn’t reach the server.');
	});
});

describe('jumpMargin: the view Jump to next counts a row in', () => {
	it('takes the pinned title line and one stuck heading off the top, and the dock’s clearance off the foot', () => {
		expect(jumpMargin({ scrollPaddingTop: '88px', scrollPaddingBottom: '176px' })).toBe('-88px 0px -176px 0px');
	});
	it('rounds out to whole pixels, so a row a fraction under the line or the dock is out of view', () => {
		expect(jumpMargin({ scrollPaddingTop: '87.5px', scrollPaddingBottom: '175.2px' })).toBe('-88px 0px -176px 0px');
	});
	it('takes nothing off where the page sets no scroll padding', () => {
		expect(jumpMargin({ scrollPaddingTop: 'auto', scrollPaddingBottom: '' })).toBe('0px 0px 0px 0px');
	});
});

describe('rowSeen: where a changing row is, from its observer entry', () => {
	const at = (intersectionRatio: number, height = 56) => ({ intersectionRatio, boundingClientRect: { height } });
	it('is in view only while all of it is, allowing for rounding', () => {
		expect(rowSeen(at(1))).toBe('in');
		expect(rowSeen(at(0.995))).toBe('in');
	});
	it('is out of view while any of it is cut off by the title line or the dock, or off the screen', () => {
		expect(rowSeen(at(0.5))).toBe('out');
		expect(rowSeen(at(0))).toBe('out');
	});
	it('is gone while it has no box, so Jump to next never offers it', () => {
		expect(rowSeen(at(0, 0))).toBe('gone');
	});
});

describe('nextOutOfView: the row Jump to next goes to', () => {
	const order = ['a', 'b', 'c', 'd'];
	it('starts from the top, skipping rows already in view', () => {
		expect(nextOutOfView(order, new Set(['c', 'd']), null)).toBe('c');
	});
	it('goes on after the row it went to last, round to the top again', () => {
		expect(nextOutOfView(order, new Set(['a', 'c', 'd']), 'c')).toBe('d');
		expect(nextOutOfView(order, new Set(['a', 'c']), 'c')).toBe('a');
	});
	it('comes back to the last row once it is the only one out of view again', () => {
		expect(nextOutOfView(order, new Set(['b']), 'b')).toBe('b');
	});
	it('starts from the top when the row it went to last no longer changes', () => {
		expect(nextOutOfView(order, new Set(['b', 'd']), 'x')).toBe('b');
	});
	it('has nowhere to go while every changing row is in view', () => {
		expect(nextOutOfView(order, new Set(), 'a')).toBeNull();
		expect(nextOutOfView([], new Set(), null)).toBeNull();
	});
});

describe('unitExample: what a unit change does to a value, beside its choice', () => {
	it('converts from the nearest unit of the kind typed, or keeps the number', () => {
		expect(unitExample('convert', 'mi', STARTER)).toBe('10 km becomes 6.214 mi');
		expect(unitExample('convert', 'lb', STARTER)).toBe('10 kg becomes 22.046 lb');
		expect(unitExample('relabel', 'km', STARTER)).toBe('10 mi becomes 10 km');
	});
	it('starts from the unit the field is in now, and says when the two don’t convert', () => {
		expect(unitExample('convert', 'lb', STARTER, 'kg')).toBe('10 kg becomes 22.046 lb');
		expect(unitExample('convert', 'lb', STARTER, 'g')).toBe('10 g becomes 0.022 lb');
		expect(unitExample('relabel', 'lb', STARTER, 'kg')).toBe('10 kg becomes 10 lb');
		expect(unitExample('convert', 'km', STARTER, 'kg')).toBe('kg can’t be converted to km');
		expect(unitExample('relabel', 'plates', STARTER, 'kg')).toBe('10 kg becomes 10 plates');
		expect(unitExample('convert', 'plates', STARTER, 'kg')).toBe('kg can’t be converted to plates');
		// Nothing changes for a field already in that unit.
		expect(unitExample('convert', 'kgs', STARTER, 'kg')).toBe('');
	});
	it('says nothing for a word the units don’t know, or nothing typed', () => {
		expect(unitExample('convert', 'laps', STARTER)).toBe('');
		expect(unitExample('convert', '', STARTER)).toBe('');
		expect(unitExample('convert', '', STARTER, 'kg')).toBe('');
	});
	it('reads the field’s unit from its option, and offers another of its kind as the placeholder', () => {
		expect(fieldUnit({ value: 'Weight', label: 'Weight · 3 Tasks · kg' }, STARTER)).toBe('kg');
		expect(fieldUnit({ value: 'Pages', label: 'Pages · 1 Task · no unit' }, STARTER)).toBe('');
		expect(fieldUnit({ value: 'Pages', label: 'Pages · 1 Task', units: ['no unit', 'pages'] }, STARTER)).toBe('pages');
		expect(fieldUnit(undefined, STARTER)).toBe('');
		expect(unitNear('kg', STARTER)).toBe('lb');
		expect(unitNear('km', STARTER)).toBe('mi');
		expect(unitNear('min', STARTER)).toBe('h');
		expect(unitNear('pages', STARTER)).toBe('');
	});
	it('asks with placeholders that turn, never one fixed unit or note', () => {
		const fields = [...BULK.pause.fields, ...BULK.convert_unit.fields];
		for (const f of fields) if (f.kind === 'text' && f.placeholder) expect(f.placeholder).toMatch(/^\{\w+\}$/);
	});
});
