// Which pages keep a copy for offline use, under what address, and which are drawn anew after a save.
import { expect, it } from 'vitest';
import { sayDay } from '#lib/copy.ts';
import type { KeptPage } from '#lib/keeping.ts';
import { addressOf, asCopy, changesPlan, isDueAgain, isFile, isOpening, keepsCopy, notNeeded, opensAtOnce, pageOf, REST_MOST, SAID_MS, savesNothing, staleAfter, todaysCopy } from './pages';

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
	expect(staleAfter('/settings')).toEqual(['/settings', '/']);
	expect(staleAfter('/q/1')).toEqual([]);
	expect(staleAfter('/api/habits/1')).toEqual([]);
	expect(keepsCopy('/q/1')).toBe(false);
	expect(keepsCopy('/log/1')).toBe(true);
});

it('every page keeps a copy but those that are nothing without the server', () => {
	for (const p of ['/', '/habits', '/habits/1/chain', '/stats', '/settings', '/library', '/journal']) expect(keepsCopy(p), p).toBe(true);
	for (const p of ['/login', '/logout', '/setup', '/private', '/q/1', '/api/up', '/journal/export']) expect(keepsCopy(p), p).toBe(false);
});

it('a page the server names is drawn anew when something changed since and its copy is old enough, at once after a new plan', () => {
	const page: KeptPage = { address: '/stats', every: 1000 };
	const due = (stands: string, at: number, more = {}, replanned = false) => isDueAgain({ ...page, ...more }, { stands, at }, 'b', { replanned, now: 5000 });
	expect(isDueAgain(page, null, 'b')).toBe(true);
	expect([due('b', 0), due('b', 0, { plan: true }, true)]).toEqual([false, false]);
	expect([due('a', 4500), due('a', 4000), due('a', 4500, {}, true), due('a', 4500, { plan: true }), due('a', 4500, { plan: true }, true)]).toEqual([false, true, false, false, true]);
});

it('a day that began without the server opens on the list drawn ahead for it, as long as there is one', () => {
	const list = { dayStart: '04:00', pages: [{ address: '/', every: 0 }, { address: '/log/1', on: '2026-12-27', every: 0 }, { address: '/', on: '2026-12-27', every: 0 }] };
	const drawn = { stands: 'a', at: new Date('2026-12-26T21:00:00').getTime() };
	const open = (t: string) => todaysCopy(list, drawn, new Date(t));
	expect(open('2026-12-26T23:59:00')).toBe('/');
	expect(open('2026-12-27T03:59:00')).toBe('/');
	expect(open('2026-12-27T04:00:00')).toBe('/?on=2026-12-27');
	// None was drawn for the day after: the last one there is.
	expect(open('2026-12-28T08:00:00')).toBe('/?on=2026-12-27');
	// The server answered since: its list is newer than those drawn before.
	expect(todaysCopy(list, { ...drawn, at: new Date('2026-12-27T09:00:00').getTime() }, new Date('2026-12-27T10:00:00'))).toBe('/');
	expect(todaysCopy(null, drawn, new Date('2026-12-27T08:00:00'))).toBe('/');
});

it('a save that may have changed the plan has the days ahead drawn anew, a log does not', () => {
	for (const p of ['/habits/1', '/settings', '/library', '/api/habits/1', '/api/views', '/api/undo']) expect(changesPlan(p), p).toBe(true);
	for (const p of ['/', '/log/1', '/journal', '/api/focus', '/api/occurrence/1', '/api/tell', '/api/hear']) expect(changesPlan(p), p).toBe(false);
});

it('sound on its way to words saves nothing, so no copy is drawn anew for it', () => {
	expect(['/api/hear', '/api/tell', '/', '/log/1'].map(savesNothing)).toEqual([true, false, false, false]);
});

it('copies of days that were ahead go, and of the rest those kept longest ago', () => {
	const pages: KeptPage[] = [{ address: '/', every: 0 }, { address: '/', on: '2026-12-27', every: 0 }, { address: '/stats', every: 0 }];
	expect(notNeeded(['/?on=2026-12-26', '/', '/stats', '/?on=2026-12-27', '/journal'], pages)).toEqual(['/?on=2026-12-26']);
	const opened = Array.from({ length: REST_MOST + 2 }, (_, i) => `/log/${i}`);
	expect(notNeeded(['/', ...opened], pages)).toEqual(['/log/0', '/log/1']);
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
