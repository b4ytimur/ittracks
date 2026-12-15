// One look for each job across Settings: a list ends in the add slot, a row's acts are in its ⋯, and more opens with ›.
import { readdirSync, readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Groupings from './Groupings.svelte';
import Packs from './Packs.svelte';
import Parts from './Parts.svelte';

const html = (c: unknown, props: Record<string, unknown>) => (render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(c, { props }).body.replace(/<!--.*?-->/g, '');
const noop = () => {};
const sources = [
	...readdirSync('src/lib/settings')
		.filter((f) => f.endsWith('.svelte'))
		.map((f) => [f, readFileSync(`src/lib/settings/${f}`, 'utf8')] as const),
	['settings/+page.svelte', readFileSync('src/routes/(app)/settings/+page.svelte', 'utf8')] as const
];

describe('Settings, one look for each job', () => {
	it('adds with the slot at the end of a list, never a "+ Word" button', () => {
		for (const [f, s] of sources) expect([f, s.match(/>\+ [A-Z][a-z]+<\/button>/g)]).toEqual([f, null]);
	});
	it('keeps a row’s acts in its ⋯: no × buttons of their own', () => {
		// The search's clear stays: it belongs to the field, not to a row.
		for (const [f, s] of sources) expect([f, s.match(/<button[^\n]*?aria-label="(?!Clear search)[^"]*"[^\n]*?>×<\/button>/g)]).toEqual([f, null]);
	});
	it('opens more with ›: every details is a Disclosure', () => {
		for (const [f, s] of sources) {
			for (const d of s.match(/<details[^>]*>\s*<summary[^>]*>.{0,60}/g) ?? []) {
				expect([f, d]).toEqual([f, expect.stringMatching(/^<details class="disclosure[^"]*">\s*<summary[^>]*><span class="chev" aria-hidden="true">›<\/span>/)]);
			}
		}
	});
});

describe('Settings › Parts of the day', () => {
	it('ends each part in its ⋯ with Remove, and the list in Add a part', () => {
		const b = html(Parts, { ranges: [{ name: 'Morning', start: '06:00', end: '10:00' }], used: [], onsave: noop });
		expect(b).toMatch(/aria-label="More for Morning"[^>]*>.*?<\/button> <div class="menu" role="menu"[^>]*><button[^>]*><span class="menu-label">Remove<\/span>/);
		expect(b).toContain('<span aria-hidden="true">+</span><span>Add a part</span></button>');
		expect(b).not.toContain('>×<');
	});
});

describe('Settings › Groupings', () => {
	it('ends the groupings in Add a grouping', () => {
		const tags = { id: 'tags', name: 'Tags', one: 'tag', levels: [{ id: 1, name: 'main', weight: 1 }] };
		expect(html(Groupings, { groupings: [tags], tags: [], onsave: noop })).toMatch(/<button type="button" class="ghost-slot se-add"><span aria-hidden="true">\+<\/span><span>Add a grouping<\/span><\/button>$/);
	});
});

describe('Settings › Starter packs', () => {
	it('opens what a pack brings with ›', () => {
		const b = html(Packs, { packs: [], have: { units: [], groupings: [], measures: [], taskTypes: [] } });
		expect(b).toContain('<details class="disclosure option-more"><summary class="meta"><span class="chev" aria-hidden="true">›</span>What Gym brings</summary>');
	});
});
