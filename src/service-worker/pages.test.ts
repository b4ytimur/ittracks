// Which pages keep a copy for offline use, under what address, and which are drawn anew after a save.
import { expect, it } from 'vitest';
import { addressOf, asCopy, isFile, keepsCopy, pageOf, staleAfter } from './pages';

const at = (a: string) => {
	const u = new URL(a, 'https://habits.example.org');
	return addressOf(u.pathname, u.searchParams);
};

it('a copy is kept under the page, not under how it was reached', () => {
	expect(at('/')).toBe('/');
	expect(at('/?finished=1')).toBe('/');
	expect(at('/?day=2026-12-24&x-sveltekit-invalidated=01')).toBe('/?day=2026-12-24');
	// A form's action is in the address of the page that shows its result: ?/skip.
	expect(at('/?/skip')).toBe('/');
	expect(pageOf('/__data.json')).toBe('/');
	expect(pageOf('/log/1/__data.json')).toBe('/log/1');
});

it('a save makes its page and Today old; a quick log is never kept, nor opened again, as that may log once more', () => {
	expect(staleAfter('/')).toEqual(['/']);
	expect(staleAfter('/log/1')).toEqual(['/log/1', '/']);
	expect(staleAfter('/settings')).toEqual(['/']);
	expect(staleAfter('/q/1')).toEqual([]);
	expect(staleAfter('/api/habits/1')).toEqual([]);
	expect(keepsCopy('/q/1')).toBe(false);
	expect(keepsCopy('/log/1')).toBe(true);
});

it('files and answers for programs are left to the browser', () => {
	for (const p of ['/api/up', '/journal/export', '/habits/1/template.json', '/settings/ittracks.mcpb']) expect(isFile(p), p).toBe(true);
	for (const p of ['/', '/stats', '/habits/1', '/gallery/morning-run']) expect(isFile(p), p).toBe(false);
});

it('a copy says it is one', () => {
	expect(asCopy('<!doctype html>\n<html lang="en"><head></head></html>')).toContain('<html data-copy lang="en">');
});
