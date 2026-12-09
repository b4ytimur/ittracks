import { describe, expect, it } from 'vitest';
import { barSays, BULK, openingButton, takesAnswer } from './catalog';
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
