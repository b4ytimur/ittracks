// The + in a phone's bar: the same sheet on every page, with what the page makes first.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import AddHere, { type CanAdd } from './AddHere.svelte';
import { send, Talk } from '#lib/tell/talk.svelte.ts';
import { ownFirst, type Offer } from './adding.svelte.ts';

const can: CanAdd = { today: '2026-11-27', dayStart: '00:00', todos: true, reminds: true, past: true, note: true, tell: false, talk: false };
const html = (offer: Offer = {}, more: Partial<CanAdd> = {}) => render(AddHere, { props: { can: { ...can, ...more }, offer, tell: new Talk({ send, changed: () => {}, newId: () => '' }) } }).body.replace(/<!--.*?-->/g, '');
const rows = (b: string) => [...b.matchAll(/<span class="menu-label">([^<]+)<\/span>/g)].map((m) => m[1]);

describe('AddHere', () => {
	it('has a line for a to-do over everything else that can be added', () => {
		const b = html();
		expect(b).toMatch(/<input[^>]*aria-label="Add a to-do"/);
		expect(b.indexOf('<input')).toBeLessThan(b.indexOf('Something else'));
		expect(rows(b)).toEqual(['Habit', 'Task in the Library', 'Log a past day', 'Note for today']);
		expect(b).toContain('href="/?day=2026-11-26"');
		expect(b).toContain('href="/#note"');
	});
	it('without To-dos has no line for one, and nothing to tell the rest from', () => {
		const b = html({}, { todos: false, past: false, note: false });
		expect(b).not.toContain('<input');
		expect(b).not.toContain('Something else');
		expect(rows(b)).toEqual(['Habit', 'Task in the Library']);
	});
	it('starts with what the page makes', () => {
		expect(rows(html({ own: { label: 'Card on this board', onselect: () => {} } }))[0]).toBe('Card on this board');
	});
	it('writes the note as the page says, or not at all where the page has none to write', () => {
		const b = html({ note: { label: 'Note for this day', onselect: () => {} } });
		expect(rows(b).at(-1)).toBe('Note for this day');
		expect(b).not.toContain('/#note');
		expect(rows(html({ note: null }))).not.toContain('Note for today');
	});
});

describe('ownFirst', () => {
	const ways = [{ label: 'Habit', href: '/habits/new' }, { label: 'Task in the Library', href: '/library/new' }];
	it('moves up what every page can add too, by its name here and the page’s own address', () => {
		expect(ownFirst({ label: 'New task', href: '/library/new?area=a1' }, ways)).toEqual([{ label: 'Task in the Library', href: '/library/new?area=a1' }, ways[0]]);
	});
	it('leaves the list as it is for a page that makes nothing', () => {
		expect(ownFirst(undefined, ways)).toBe(ways);
	});
});
