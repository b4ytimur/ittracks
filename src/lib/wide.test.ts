import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readScreen, screenSaid } from './wide.ts';

describe('what the browser says of its screen', () => {
	it('comes back from the cookie as it was said', () => {
		expect(readScreen(screenSaid(true, false))).toEqual({ wide: true, phone: false });
		expect(readScreen(screenSaid(false, true))).toEqual({ wide: false, phone: true });
		expect(readScreen(screenSaid(false, false))).toEqual({ wide: false, phone: false });
	});
	it('nothing said yet is neither', () => expect(readScreen(undefined)).toEqual({ wide: false, phone: false }));
});

it('draws a grip or a title line’s own controls only inside an {#if}, as a phone and a wider screen differ in them', () => {
	// The server draws what this browser said last, which a turned phone no longer is. The browser puts right an {#if} that
	// went the other way; a snippet drawn with ?.() leaves no mark of having been left out, and the page fails on it.
	const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.svelte'));
	expect(files.length).toBeGreaterThan(100);
	expect(files.filter((f) => /\{@render [\w.]*(grip|actions)\?\.\(/.test(readFileSync(`src/${f}`, 'utf8')))).toEqual([]);
});
