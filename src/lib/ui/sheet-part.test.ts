// The parts of a phone's sheet: a question in a frame of its own (SheetPart), its answers (SheetPick, SheetTicks) and what
// a thing can do in named cards (WayGroups); on a wider screen each is what a form always was.
import { describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { PHONE_SCREEN } from '#lib/wide.ts';
import AreaChips from './AreaChips.svelte';
import SheetPart from './SheetPart.svelte';
import SheetPick from './SheetPick.svelte';
import SheetTicks from './SheetTicks.svelte';
import WayGroups from './WayGroups.svelte';

const draw = (part: unknown, props: Record<string, unknown>, phone = true) =>
	render(part as Component<Record<string, unknown>>, { props, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');
const html = (s: string) => createRawSnippet(() => ({ render: () => s }));

describe('SheetPart, one question of a sheet', () => {
	it('is a card named by the question, with its note over what answers it', () => {
		const b = draw(SheetPart, { name: 'If you miss a day', note: 'Only for a rotation.', children: html('<p>answers</p>') });
		const id = b.match(/<section class="card sheet-part[^"]*" aria-labelledby="([^"]+)">/)?.[1];
		expect(id).toBeTruthy();
		expect(b).toMatch(new RegExp(`<h3[^>]*><span class="sp-name[^"]*" id="${id}">If you miss a day</span></h3> *<p class="sp-note meta[^"]*">Only for a rotation.</p> *<p>answers</p>`));
	});
	it('keeps its name for a screen reader where the sheet’s title says it already', () => {
		const b = draw(SheetPart, { name: 'Start page', named: false, children: html('<p>answers</p>') });
		expect(b).toMatch(/<h3 class="vh[^"]*"><span class="sp-name vh[^"]*"/);
	});
	it('is the label of the one control it holds, and what comes after stands outside it', () => {
		const b = draw(SheetPart, { name: 'After', control: true, children: html('<select></select>'), after: html('<p>more</p>') });
		expect(b).toMatch(/<label class="sp-one[^"]*"><span class="sp-name[^"]*"[^>]*>After<\/span> *<select><\/select><\/label> *<p>more<\/p>/);
		expect(b).not.toContain('<h3');
	});
	it('is no frame on a wider screen: only what it holds, a label, or a named group', () => {
		const props = { name: 'Order', children: html('<select></select>') };
		expect(draw(SheetPart, props, false).trim()).toBe('<select></select>');
		expect(draw(SheetPart, { ...props, wide: 'label' }, false)).toMatch(/<label[^>]*>Order <select><\/select><\/label>/);
		expect(draw(SheetPart, { ...props, wide: 'group' }, false)).toMatch(/<fieldset class="card[^"]*"><legend class="muted[^"]*">Order<\/legend> *<select><\/select>/);
	});
});

describe('the answers of a question', () => {
	const options = [{ value: 'wait', label: 'Wait', note: 'the Variant stays due' }, { value: 'skip', label: 'Skip ahead', blocked: true }];
	it('SheetPick: a row each, what one comes to under its name, the one now checked', () => {
		const b = draw(SheetPick, { label: 'If you miss a day', options, value: 'wait' });
		expect(b).toMatch(/<div class="ways ways-told[^"]*" role="radiogroup" aria-label="If you miss a day">/);
		expect([...b.matchAll(/<input class="vh" type="radio"[^>]*>/g)].map((m) => /checked/.test(m[0]))).toEqual([true, false]);
		expect(b).toMatch(/<span class="menu-label">Wait<\/span> *<span class="menu-note meta"[^>]*>The Variant stays due<\/span>/);
		expect(b).toMatch(/<label class="blocked-way[^"]*">/);
	});
	it('SheetPick on a wider screen: a radio button and its sentence', () => {
		const b = draw(SheetPick, { label: 'If you miss a day', options, value: 'wait' }, false);
		expect(b).not.toContain('class="ways');
		expect(b).toMatch(/<input type="radio"[^>]*checked[^>]*\/> Wait: the Variant stays due<\/label>/);
	});
	it('SheetTicks: several can be on, each a row with its own box', () => {
		const b = draw(SheetTicks, { label: 'Areas', options: [{ value: 'a', label: 'Fitness' }, { value: 'b', label: 'Focus' }], on: ['b'], onturn: () => {} });
		expect(b).toContain('role="group" aria-label="Areas"');
		expect([...b.matchAll(/<input class="vh" type="checkbox"([^>]*)>/g)].map((m) => /checked/.test(m[1]))).toEqual([false, true]);
	});
});

describe('WayGroups, what a thing can do', () => {
	const cards = (b: string) => b.split('<div class="card ways').slice(1).map((c) => [...c.matchAll(/<(?:p class="sp-name"[^>]*|span class="menu-label")>([^<]+)</g)].map((m) => m[1]));
	it('puts the rows up to a divider or a name in one card', () => {
		const b = draw(WayGroups, {
			items: [{ label: 'Rename' }, '-', { label: 'Duplicate' }, { label: 'Share' }, { label: 'Do it later', heading: true }, { label: 'Skip today' }]
		});
		expect(cards(b)).toEqual([['Rename'], ['Duplicate', 'Share'], ['Do it later', 'Skip today']]);
		expect(b.match(/role="group" aria-label="([^"]+)"/g)).toEqual(['role="group" aria-label="Do it later"']);
	});
	it('draws no card for nothing: dividers at an end or side by side, a name with no rows', () => {
		expect(cards(draw(WayGroups, { items: ['-', '-', { label: 'Open' }, '-', { label: 'Empty', heading: true }] }))).toEqual([['Open']]);
		expect(draw(WayGroups, { items: [] })).not.toContain('card');
	});
});

describe('AreaChips, which Area a thing is in', () => {
	const areas = [{ id: 'a', name: 'Fitness', icon: '💪' }, { id: 'b', name: 'Mind' }];
	it('is a row for None and each Area in a sheet, with + New Area under them', () => {
		const b = draw(AreaChips, { areas, value: 'b', icons: true, rows: true });
		expect([...b.matchAll(/<span class="menu-label[^"]*">([^<]+)</g)].map((m) => m[1])).toEqual(['None', '💪 Fitness', 'Mind']);
		expect(b.match(/<input[^>]*checked[^>]*>/g)).toHaveLength(1);
		expect(b).toMatch(/<\/label><\/div> *<button type="button">\+ New Area/);
		expect(b).not.toContain('class="chips"');
	});
	it('is one track of chips anywhere else', () => {
		expect(draw(AreaChips, { areas, value: 'b' }, false)).toMatch(/aria-pressed="true">Mind<\/button>/);
	});
});
