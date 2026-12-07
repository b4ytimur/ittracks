// The card builder teaches as it goes: a line under each choice in the card's own words, the reason beside what it
// leaves out, card types that don't fit listed with what they need, and Series shown only where it does something.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import type { Catalog } from './catalog';
import { makeCard, type StatCard } from './model';
import CardBuilder from './ui/CardBuilder.svelte';

const catalog: Catalog = {
	habits: [{ id: 'h1', name: 'Read', direction: 'build', archived: false, areaId: null, hasCost: false, logged: 3 }],
	tasks: [{ id: 't1', name: 'Book', areaId: null, tags: [], measures: [], targets: false, logged: 3 }],
	metrics: [
		{ id: 'mood', taskId: 't1', name: 'Mood', type: 'choice', unit: null, repeats: false, targets: false, scored: false },
		{ id: 'pages', taskId: 't1', name: 'Pages', type: 'count', unit: 'pages', repeats: false, targets: false }
	],
	tags: [],
	groupings: [],
	areas: [],
	identities: []
};
const board = { range: '30d', filter: { areas: [], tags: [], habit: null, identity: null, direction: 'all' as const } };
const html = (initial: StatCard, live = false) =>
	render(CardBuilder, { props: { initial, catalog, measures: [], hidden: [], board, live, onsave: () => {}, oncancel: () => {} } }).body.replace(/<!--.*?-->/g, '');

describe('the card builder', () => {
	it('says what one log gives and how they combine, in this card’s words', () => {
		const b = html(makeCard({ what: { source: 'field', metrics: ['pages'] }, perLog: 'value', overTime: 'sum', bucket: 'week', look: { chart: 'bars' } }));
		expect(b).toContain('Each log gives the number logged for Pages.');
		expect(b).toContain('Each week’s numbers are added up.');
		expect(b).toContain('One bar per');
	});
	it('leaves out what a choice field can’t do, and says why beside it', () => {
		const b = html(makeCard({ what: { source: 'field', metrics: ['mood'] }, perLog: 'option', overTime: 'count', split: 'option', look: { chart: 'breakdown' } }));
		expect(b).toMatch(/Average, Median, Lowest, Highest and Last aren’t offered\. Options and filled-in fields can only be counted\./);
		expect(b).not.toContain('(not available)');
	});
	it('lists the card types that don’t fit, with what they need, and offers to set a goal', () => {
		const b = html(makeCard({ what: { source: 'field', metrics: ['pages'] }, perLog: 'value', look: { chart: 'bars' } }));
		expect(b).toMatch(/Goal progress needs a goal[^<]*<button type="button" class="link">Set a goal<\/button>/);
		expect(b).toContain('A streak card counts habits');
	});
	it('shows how many series only where the card type uses it', () => {
		expect(html(makeCard({ what: { source: 'field', metrics: ['pages'] }, perLog: 'value', look: { chart: 'bars' } }))).not.toContain('shown before the rest join Other');
		expect(html(makeCard({ what: { source: 'field', metrics: ['pages'] }, perLog: 'value', split: 'weekday', look: { chart: 'bars' } }))).toContain('Bars shown before the rest join Other');
	});
	it('holds every setting in All settings too, the card type and size among them', () => {
		const b = html(makeCard({ what: { source: 'outcomes' }, perLog: 'done', look: { chart: 'tile' } }), true);
		expect(b).toContain('Card type');
		expect(b).toContain('What it reads');
		expect(b).toContain('>Size<');
		expect(b).not.toContain('are in the card');
	});
	it('names each control by its label alone, and ties its lines to it as a description', () => {
		const b = html(makeCard({ what: { source: 'field', metrics: ['mood'] }, perLog: 'option', overTime: 'count', split: 'option', look: { chart: 'breakdown' } }));
		const label = b.match(/<label class="label" for="([^"]+)">How the logs combine<\/label>/);
		expect(label).not.toBeNull();
		const select = b.match(new RegExp(`<select id="${label![1]}" aria-describedby="([^"]+)"`));
		expect(select).not.toBeNull();
		const ids = select![1].split(' ');
		expect(ids.length).toBeGreaterThan(1);
		for (const id of ids) expect(b).toMatch(new RegExp(`<p class="field-hint meta[^"]*" id="${id}">`));
		expect(b).not.toMatch(/<label[^>]*>(?:(?!<\/label>)[\s\S])*aren’t offered/);
	});
	it('ties the reason Save card waits to the button', () => {
		const b = html(makeCard({ what: { source: 'field' }, perLog: 'value', look: { chart: 'bars' } }));
		const why = b.match(/<p class="field-hint meta[^"]*" id="([^"]+)">Save card waits until this is put right/);
		expect(why).not.toBeNull();
		expect(b).toMatch(new RegExp(`aria-describedby="${why![1]}"[^>]*>Save card<`));
	});
	it('says what is left to pick in the preview, not “marked below”', () => {
		const b = html(makeCard({ what: { source: 'field' }, perLog: 'value', look: { chart: 'bars' } }));
		expect(b).toContain('Put right first: Pick a field to read.');
		expect(b).not.toContain('marked below');
	});
});

describe('the habits a card can read, and its since date', () => {
	const withArchived: Catalog = {
		...catalog,
		habits: [
			{ id: 'h0', name: 'Stretch', direction: 'build', archived: true, areaId: null, hasCost: false, logged: 9 },
			...catalog.habits,
			{ id: 'h2', name: 'Walk', direction: 'build', archived: false, areaId: null, hasCost: false, logged: 1 }
		]
	};
	const page = (initial: StatCard, today?: string) =>
		render(CardBuilder, { props: { initial, catalog: withArchived, measures: [], hidden: [], board, today, onsave: () => {}, oncancel: () => {} } }).body.replace(/<!--.*?-->/g, '');
	it('offers archived habits after the live ones, marked, so a card can read their history', () => {
		const b = page(makeCard({ what: { source: 'outcomes' }, perLog: 'done' }));
		const names = [...b.matchAll(/class="toggle" aria-pressed="(?:true|false)">([^<]+)<\/button>/g)].map((m) => m[1]);
		const habits = names.filter((n) => ['Read', 'Walk', 'Stretch (archived)'].includes(n));
		expect(habits).toEqual(['Read', 'Walk', 'Stretch (archived)']);
		expect(names).not.toContain('Stretch');
	});
	it('keeps a card that names an archived habit, pressed', () => {
		const b = page(makeCard({ what: { source: 'outcomes' }, perLog: 'done', filter: { habits: ['h0'] } }));
		expect(b).toContain('aria-pressed="true">Stretch (archived)</button>');
	});
	it('takes the account’s today for the latest date since can be', () => {
		const b = page(makeCard({ what: { source: 'outcomes' }, perLog: 'done', range: 'since:2026-01-01' }), '2026-03-04');
		expect(b).toMatch(/type="date"[^>]*max="2026-03-04"/);
	});
});
