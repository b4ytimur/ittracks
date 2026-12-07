// ViewSentence: the view-name menu holds the view's housekeeping, in Use, the same on every page that has a sentence.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import ViewSentence from './ViewSentence.svelte';
import { libraryWords, todayWords } from './view-words';
import { viewSettings, viewState, type ViewState } from './views';

const morning = { id: 'v1', name: 'Morning', page: 'library' as const, state: viewState.parse({ sort: 'name' }) };
const came = viewState.parse({});

/** The view-name menu's rows, in order: each label, and --- for a rule. */
function menu(p: { on?: string; current?: ViewState; reset?: ViewState }) {
	const current = p.current ?? came;
	const views = viewSettings.parse({ saved: [morning], active: p.on ? { library: p.on } : {}, open: { library: 'last' } });
	const body = render(ViewSentence, { props: { page: 'library', views, current, words: libraryWords(current, { areas: false }), reset: p.reset } }).body;
	const tail = body.slice(body.indexOf('aria-label="Views of Library"'));
	const rows = tail.slice(0, tail.indexOf('</div>')).match(/<hr|<span class="menu-label">[^<]*/g) ?? [];
	return rows.map((r) => (r === '<hr' ? '---' : r.replace('<span class="menu-label">', '')));
}

/** What the page can open with, as the menu ends: one of a set, each its own item. */
const OPENS = ['Library opens with the view I was on last', 'Library opens with Default', 'Library opens with Morning'];

describe('the view-name menu', () => {
	it('on a view you made: the views, New view, then Rename view and Delete view, the layout, then what the page opens with', () => {
		expect(menu({ on: 'v1', current: morning.state })).toEqual(['Default', 'Morning', 'New view', '---', 'Rename view', 'Delete view', '---', 'Layout: Standard', '---', ...OPENS]);
	});
	it('on Default as it came: nothing of its own to do, so no Rename, Delete or Reset', () => {
		expect(menu({ reset: came })).toEqual(['Default', 'Morning', 'New view', '---', 'Layout: Standard', '---', ...OPENS]);
	});
	it('on Default changed from what it came as: Reset view, where the page offers one', () => {
		const changed = viewState.parse({ sort: 'name' });
		expect(menu({ current: changed, reset: came })).toEqual(['Default', 'Morning', 'New view', '---', 'Reset view', '---', 'Layout: Standard', '---', ...OPENS]);
		expect(menu({ current: changed })).not.toContain('Reset view');
	});
	it('with starting sentences: Start from a template, for the view it is on', () => {
		const starters = [{ name: 'Standard', state: came }, { name: 'Week first', state: viewState.parse({ sort: 'used' }) }];
		const views = viewSettings.parse({ saved: [morning], active: { library: 'v1' } });
		const body = render(ViewSentence, { props: { page: 'library', views, current: morning.state, words: libraryWords(morning.state, { areas: false }), starters } }).body;
		expect(body).toContain('Start from a template');
		expect(body).toContain('Morning takes a template’s words.');
	});
	it("shows each view's sentence under its name, so a view says what it holds before it is picked", () => {
		const views = viewSettings.parse({ saved: [morning] });
		const body = render(ViewSentence, { props: { page: 'library', views, current: came, words: libraryWords(came, { areas: false }), say: (s: ViewState) => `sorted ${s.sort || 'as it came'}` } }).body;
		expect(body).toContain('sorted name');
	});
	it('says what the page opens with as one ticked item of a set', () => {
		const views = viewSettings.parse({ saved: [morning], open: { library: 'v1' } });
		const body = render(ViewSentence, { props: { page: 'library', views, current: came, words: libraryWords(came, { areas: false }) } }).body;
		expect(body.replace(/<!--.*?-->/g, '')).toMatch(/aria-checked="true"[^>]*><span[^>]*>✓<\/span><span class="menu-label">Library opens with Morning/);
	});
});

describe('a word with nothing to pick', () => {
	it('is said, not pressed', () => {
		const views = viewSettings.parse({});
		const body = render(ViewSentence, { props: { page: 'library', views, current: came, words: libraryWords(came, { areas: false }) } }).body;
		expect(body).toMatch(/<span class="said[^"]*">every Task<\/span>/);
		expect(body).not.toContain('aria-label="What it shows: every Task"');
	});
	it('a view you made never resets, however it differs', () => {
		expect(menu({ on: 'v1', current: viewState.parse({ sort: 'newest' }), reset: came })).not.toContain('Reset view');
	});
});

describe("Today's by word", () => {
	it('ends with where Breaking stands, after a rule, never ticked', () => {
		const current = viewState.parse({ sort: 'manual' });
		const views = viewSettings.parse({});
		const words = todayWords(current, { areas: [], identities: [], parts: false, breaking: true });
		const body = render(ViewSentence, { props: { page: 'today', views, current, words } }).body;
		const tail = body.slice(body.indexOf('aria-label="How it is arranged"'));
		const rows = tail.slice(0, tail.indexOf('</div>')).match(/<hr|aria-checked="(true|false)"|<span class="menu-label">[^<]*/g) ?? [];
		expect(rows.map((r) => (r === '<hr' ? '---' : r.replace('<span class="menu-label">', '')))).toEqual([
			'aria-checked="false"', 'by time',
			'aria-checked="true"', 'in my order',
			'aria-checked="false"', 'by name',
			'aria-checked="false"', 'at risk first',
			'---',
			'by part of day: set parts of the day first',
			'by Area: add an Area on Habits first',
			'---',
			'aria-checked="false"', 'breaking first'
		]);
	});
	it('a choice that needs something first is a link to where it is set, never ticked', () => {
		const current = viewState.parse({});
		const words = todayWords(current, { areas: [], identities: [], parts: false, breaking: false, identitiesOn: true });
		const body = render(ViewSentence, { props: { page: 'today', views: viewSettings.parse({}), current, words } }).body;
		expect(body).toContain('href="/settings?g=day#parts"><span class="menu-label">by part of day: set parts of the day first');
		expect(body).toContain('href="/identities"><span class="menu-label">by Identity: say who you want to be first');
	});
});

describe('a word of several that can be on together', () => {
	it('ticks each on its own, as a checklist', () => {
		const current = viewState.parse({ areas: ['a1', 'a2'] });
		const words = todayWords(current, { areas: [{ id: 'a1', name: 'Fitness' }, { id: 'a2', name: 'Focus' }, { id: 'a3', name: 'Home' }], identities: [], parts: false, breaking: false });
		const body = render(ViewSentence, { props: { page: 'today', views: viewSettings.parse({}), current, words } }).body;
		const checks = body.match(/role="menuitemcheckbox" aria-checked="(true|false)"/g) ?? [];
		expect(checks).toEqual(['role="menuitemcheckbox" aria-checked="true"', 'role="menuitemcheckbox" aria-checked="true"', 'role="menuitemcheckbox" aria-checked="false"', 'role="menuitemcheckbox" aria-checked="false"']);
	});
});
