import { describe, expect, it } from 'vitest';
import { lit, pairAt, TAB_PAGES, tabsFor } from './tabs.ts';

const names = (phone: boolean) => tabsFor(phone).map((t) => t.label);
const litAt = (phone: boolean, path: string) => tabsFor(phone).filter((t) => lit(t, path)).map((t) => t.label);

describe('the bar', () => {
	it('has a tab for each page, and four on a phone', () => {
		expect(names(false)).toEqual(['Today', 'Habits', 'Library', 'History', 'Stats', 'Settings']);
		expect(names(true)).toEqual(['Today', 'Habits', 'Stats', 'More']);
	});
	it('lights the page you are on and what is under it', () => {
		expect(litAt(false, '/')).toEqual(['Today']);
		expect(litAt(false, '/habits/new')).toEqual(['Habits']);
		expect(litAt(false, '/library/abc')).toEqual(['Library']);
		expect(litAt(false, '/journal')).toEqual(['History']);
		expect(litAt(false, '/identities')).toEqual([]);
		expect(litAt(false, '/log/abc')).toEqual([]);
	});
	it('on a phone lights the tab that holds the page, always one', () => {
		expect(litAt(true, '/library/abc')).toEqual(['Habits']);
		expect(litAt(true, '/history')).toEqual(['Stats']);
		expect(litAt(true, '/journal')).toEqual(['Stats']);
		expect(litAt(true, '/settings/theme/x')).toEqual(['More']);
		expect(litAt(true, '/identities')).toEqual(['More']);
		expect(litAt(true, '/gallery/x')).toEqual(['More']);
	});
	it('loses no page on a phone: each has a tab, or shares one', () => {
		for (const p of TAB_PAGES) expect(litAt(true, p.href)).toHaveLength(1);
	});
});

describe('pairAt', () => {
	it('gives the same two pages from either of them, the tab first', () => {
		for (const at of ['/habits', '/library']) expect(pairAt(at).map((t) => t.label)).toEqual(['Habits', 'Library']);
		for (const at of ['/stats', '/history']) expect(pairAt(at).map((t) => t.label)).toEqual(['Stats', 'History']);
	});
	it('is empty for a page with a tab alone, or none', () => {
		for (const at of ['/', '/settings', '/gallery']) expect(pairAt(at)).toEqual([]);
	});
});
