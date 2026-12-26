// Which pages keep a copy for offline use, under what address, and which are drawn anew after a save.
import { expect, it } from 'vitest';
import { sayDay } from '#lib/copy.ts';
import { addressOf, asCopy, isFile, isOpening, keepsCopy, opensAtOnce, pageOf, SAID_MS, staleAfter } from './pages';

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

it('the app opens on the copy of Today at once, until the day it lists is over', () => {
	const at = (t: string) => new Date(`2026-12-26T${t}:00`);
	expect(opensAtOnce(sayDay('2026-12-26', '00:00'), at('23:59'))).toBe(true);
	expect(opensAtOnce(sayDay('2026-12-25', '04:00'), at('03:59'))).toBe(true);
	expect(opensAtOnce(sayDay('2026-12-25', '04:00'), at('04:00'))).toBe(false);
	// Any page the server says nothing of: another start page, a past day, a log.
	expect(opensAtOnce(null, at('12:00'))).toBe(false);
	expect(opensAtOnce('', at('12:00'))).toBe(false);
});

it('opening the app is no reload, no link followed, and not the page a quick link says on what it did', () => {
	const open = (r: { referrer?: string; cache?: RequestCache } = {}, address = '/', sinceLink = Infinity) =>
		isOpening({ referrer: '', cache: 'default', ...r }, new URL(address, 'https://habits.example.org'), sinceLink);
	expect(open()).toBe(true);
	expect(open({ referrer: 'about:client' })).toBe(true);
	expect(open({ referrer: 'https://habits.example.org/habits' })).toBe(false);
	expect(open({ cache: 'no-cache' })).toBe(false);
	expect(open({ cache: 'reload' })).toBe(false);
	expect(open({}, '/?finished=1')).toBe(false);
	expect(open({}, '/', 1000)).toBe(false);
	expect(open({}, '/', SAID_MS + 1)).toBe(true);
});
