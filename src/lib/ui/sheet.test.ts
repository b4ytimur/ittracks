import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import MenuButton from './MenuButton.svelte';
import PagePair from './PagePair.svelte';
import { PHONE_SCREEN } from '#lib/wide.ts';

const draw = (part: typeof MenuButton | typeof PagePair, props: Record<string, unknown>, phone: boolean) =>
	render(part as typeof MenuButton, { props: props as never, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');

const items = [
	{ label: 'Skip today', action: '?/skip', fields: { habit: 'h1' } },
	'-',
	{ label: 'Open Spanish', href: '/habits/h1' },
	{ label: 'By Area', checked: true, onselect: () => {} }
];

describe('MenuButton on a phone', () => {
	const props = { label: 'More for Spanish', items };
	it('opens the same choices in a sheet from the bottom, named for what it is about', () => {
		const b = draw(MenuButton, props, true);
		const id = b.match(/<dialog class="sheet" aria-labelledby="([^"]+)" tabindex="-1">/)?.[1];
		expect(id).toBeTruthy();
		expect(b).toContain(`<h2 class="sheet-title" id="${id}">More for Spanish</h2>`);
		expect(b).toMatch(/<button type="button" class="icon-button" aria-label="Close">/);
		expect(b).toMatch(/<div class="ways" role="menu" tabindex="-1" aria-label="More for Spanish">/);
		expect(b).not.toContain('class="menu"');
		// Each form is outside the sheet, so a press that closes it still sends.
		const form = b.match(/<form id="([^"]+)" method="POST" action="\?\/skip" hidden[^>]*>/)?.[1];
		expect(b).toMatch(new RegExp(`<button type="submit"[^>]*role="menuitem"[^>]*form="${form}">`));
		expect(b.indexOf('</form>')).toBeLessThan(b.indexOf('<dialog'));
	});
	it('has the same choices as the menu elsewhere, in the same order', () => {
		const labels = (b: string) => [...b.matchAll(/<span class="menu-label">([^<]+)</g)].map((m) => m[1]);
		expect(labels(draw(MenuButton, props, true))).toEqual(['Skip today', 'Open Spanish', 'By Area']);
		expect(labels(draw(MenuButton, props, false))).toEqual(labels(draw(MenuButton, props, true)));
		expect(draw(MenuButton, props, false)).not.toContain('<dialog');
	});
});

describe('PagePair', () => {
	it('on a phone: the two pages that share a tab, the one here marked', () => {
		const b = draw(PagePair, { at: '/library' }, true);
		expect(b).toMatch(/<nav class="chips page-pair" aria-label="Pages here">/);
		expect(b).toMatch(/<a class="toggle" href="\/habits"><span data-reserve="Habits">Habits<\/span><\/a>/);
		expect(b).toMatch(/<a class="toggle" href="\/library" aria-current="page"><span data-reserve="Library">Library<\/span><\/a>/);
	});
	it('elsewhere, and on a page with a tab of its own, nothing', () => {
		expect(draw(PagePair, { at: '/library' }, false)).not.toContain('<nav');
		expect(draw(PagePair, { at: '/' }, true)).not.toContain('<nav');
	});
});
