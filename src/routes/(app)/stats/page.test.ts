// The Stats page by hand: with no boards it offers the boards themselves, an empty board offers its first card, the
// range can be since a date, and a first look has its tour.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { makeCard } from '#lib/stats/model.ts';
import Page from './+page.svelte';
import { noticesEntry } from '#lib/hints-client.svelte.ts';

const catalog = { habits: [{ id: 'h1', name: 'Read', direction: 'build', archived: false, areaId: null, hasCost: false, logged: 3 }], tasks: [], metrics: [], tags: [], groupings: [], areas: [], identities: [] };
const filter = { areas: [], tags: [], habit: null, identity: null, direction: 'all' };
const board = (cards = 0, range = '30d') => ({
	id: 'b1',
	name: 'Overview',
	range,
	filter,
	template: 'overview',
	cards: Array.from({ length: cards }, (_, i) => makeCard({ id: `c${i}`, title: `Card ${i}` }))
});
const data = (b: ReturnType<typeof board> | null, logged = 4) => ({
	today: '2026-12-05',
	boards: b ? [{ id: b.id, name: b.name, cards: b.cards.length, template: b.template }] : [],
	board: b,
	items: (b?.cards ?? []).map((card) => ({ card, result: null, warnings: [], rangeKey: b!.range })),
	catalog,
	measures: [],
	hidden: [],
	open: 'last',
	suggested: [],
	gallery: [],
	templates: {
		first: [{ id: 'overview', name: 'Overview', blurb: 'Done this week and more.' }],
		more: [
			{ id: 'gym', name: 'Gym', blurb: 'Sessions per week and more.', pack: { id: 'gym', name: 'Gym' } },
			{ id: 'time', name: 'Time', blurb: 'Time per week and more.', like: 'Reading' }
		]
	},
	logged
});
const html = (d: ReturnType<typeof data>) => render(Page, { props: { data: d as never } }).body.replace(/<!--.*?-->/g, '');

describe('the Stats page', () => {
	it('with no boards, offers the templates and an empty board in place, not a pointer to the ⋯', () => {
		const b = html(data(null));
		expect(b).toContain('Make a board');
		expect(b).toContain('Done this week and more.');
		expect(b).toMatch(/Or an empty board called/);
		expect(b).not.toContain('No boards yet');
	});
	it('lists every template: those of packs you haven’t taken say they bring the pack, plain ones what replaced them', () => {
		const b = html(data(null));
		expect(b).toContain('More templates, from packs and in plain words');
		expect(b).toMatch(/<strong>Gym<\/strong>[\s\S]*?Adds the Gym pack too\./);
		expect(b).toMatch(/<strong>Time<\/strong>[\s\S]*?The plain version of Reading\./);
	});
	it('the board’s One habit lists archived habits after the live ones, marked', () => {
		const d = data(board(2));
		const withArchived = { ...d, catalog: { ...catalog, habits: [{ ...catalog.habits[0], id: 'h0', name: 'Stretch', archived: true }, ...catalog.habits] } };
		const b = html(withArchived as typeof d);
		expect(b).toMatch(/<option value="h1">Read<\/option>[\s\S]*<option value="h0">Stretch \(archived\)<\/option>/);
	});
	it('an empty board offers its first card where the cards would be', () => {
		const b = html(data(board(0)));
		expect(b).toMatch(/This board has no cards yet\. <button type="button" class="link">Add a card<\/button>/);
	});
	it('the range is one button whose menu groups its choices and ends with Since a date…, which says the date once set', () => {
		const b = html(data(board(2)));
		expect(b).toMatch(/aria-label="Range: Last 30 days" aria-haspopup="menu"/);
		const heads = [...b.matchAll(/<div class="menu-head" aria-hidden="true">([^<]+)<\/div>/g)].map((m) => m[1]);
		expect(heads).toEqual(['Calendar', 'Rolling', 'Other']);
		expect(b).toMatch(/aria-checked="true" tabindex="-1"><span class="menu-check" aria-hidden="true">✓<\/span><span class="menu-label">Last 30 days<\/span>/);
		expect(b).toMatch(/aria-checked="false" tabindex="-1"><span class="menu-check" aria-hidden="true">✓<\/span><span class="menu-label">Since a date…<\/span><\/button><\/div>/);
		const since = html(data(board(2, 'since:2026-03-01')));
		expect(since).toMatch(/aria-label="Range: Since [^"]*2026"/);
		expect(since).toMatch(/aria-checked="true" tabindex="-1"><span class="menu-check" aria-hidden="true">✓<\/span><span class="menu-label">Since [^<]*2026<\/span><\/button><\/div>/);
	});
	it('a first look with nothing logged has its tour, and no other hint beside it', () => {
		const b = html(data(board(2), 0));
		expect(b).toContain('data-tour="stats-tour"');
		expect(b).not.toContain('data-hint="stats-words"');
		const used = html(data(board(2), 4));
		expect(used).not.toContain('data-tour');
		expect(used).toContain('data-hint="stats-boards-menu"');
		expect(used).toContain('data-hint="stats-words"');
	});
	it('in the app frame, shows one hint at a time: the first on the page', () => {
		const b = render(Page, { props: { data: data(board(2), 4) as never }, context: new Map([noticesEntry()]) }).body;
		expect(b).toContain('data-hint="stats-boards-menu"');
		expect(b).not.toContain('data-hint="stats-words"');
	});
});
