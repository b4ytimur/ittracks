// The slip form: the same fields in a row of Today on a wider screen and in a phone's sheet, about a new slip or one to
// change, for a habit that is quit or kept to a limit.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { PHONE_SCREEN } from '#lib/wide.ts';
import { keyOf } from '#lib/queue.ts';
import SlipForm from './SlipForm.svelte';
import { slipCounts, slipTitle, slipWay, type DaySlip, type SlipHabit } from './slip.ts';

const habit: SlipHabit = {
	habitId: 'h1',
	name: 'No smoking',
	startDate: '2026-11-01',
	limited: false,
	slipMeans: 'A whole one',
	triggers: [{ id: 'f1', name: 'Stressed' }],
	places: ['At work'],
	with: ['alone']
};
const was: DaySlip = { id: 's1', time: '06:50', count: 2, place: 'At home', feeling: 'f1', feelingName: 'Stressed', withWhom: null, notes: 'Late.' };
const form = (phone: boolean, more: Record<string, unknown> = {}) =>
	(render as (c: unknown, o: unknown) => { body: string })(SlipForm, {
		props: { habit, day: '2026-11-27', now: '2026-11-27', ondone: () => {}, onclose: () => {}, ...more },
		context: new Map([[PHONE_SCREEN, { current: phone }]])
	}).body.replace(/<!--.*?-->/g, '');
const fields = (b: string) => [...b.matchAll(/<(?:input|textarea)[^>]* name="([^"]+)"/g)].map((m) => m[1]);

describe('the slip form', () => {
	it('sends the same fields wherever it stands, its own id among them', () => {
		expect(fields(form(true))).toEqual(['habit', 'op', 'count', 'date', 'time', 'feeling', 'place', 'withWhom']);
		expect(fields(form(false))).toEqual(fields(form(true)));
	});
	it('stands in frames on a phone, with its button on the lower edge of the sheet and no Close of its own', () => {
		const b = form(true);
		expect(b.match(/class="card sheet-part"/g)).toHaveLength(3);
		const uid = b.match(/<form id="([^"]+)"/)![1];
		expect(b).toMatch(new RegExp(`<div class="sheet-foot"><button form="${uid}" class="sheet-act primary">Log slip</button>`));
		expect(b).not.toContain('>Close<');
		// The sheet says what counts under its title.
		expect(b).not.toContain('Counts as');
		expect(slipCounts(habit)).toBe('Counts as a slip: A whole one');
		const wide = form(false);
		expect(wide).not.toMatch(/sheet-part|sheet-foot/);
		expect(wide).toMatch(/Counts as a slip: A whole one[\s\S]*>Log slip<[\s\S]*>Add a note<[\s\S]*>Close</);
	});
	it('opens on the slip it changes, which goes when the new one is saved', () => {
		const b = form(true, { slip: was });
		expect(b).toContain('name="replaces" value="s1"');
		expect(b).toContain('name="time" type="time" value="06:50"');
		expect(b).toMatch(/aria-pressed="true"[^>]*>Stressed</);
		expect(fields(b)).toContain('notes');
		expect(b).toContain('>Save the change<');
		// Changed twice with no connection: the second takes the first one's place, so only one is sent.
		expect(b).toContain('name="op" value="s1"');
		const waits = (op: string) => keyOf({ url: '/?/slip', fields: [['habit', 'h1'], ['date', '2026-11-27'], ['op', op]] });
		expect(waits('s1')).toBe(waits('s1'));
		expect(waits('a')).not.toBe(waits('b'));
	});
	it('says one where there is a limit', () => {
		expect([slipWay(true), slipTitle(true), slipTitle(true, true), slipCounts({ ...habit, limited: true })]).toEqual(['Log one…', 'Log one', 'Change one', 'Counts as one: A whole one']);
		expect(form(true, { habit: { ...habit, limited: true } })).toContain('>Log<');
		expect([slipWay(false), slipTitle(false), slipTitle(false, true)]).toEqual(['Log a slip…', 'Log a slip', 'Change a slip']);
	});
});
