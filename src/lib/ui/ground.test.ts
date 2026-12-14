// (l) The ground is decoration: assistive tech skips it, the pointer passes through it and nothing in it takes focus. Its
// root is aria-hidden, and its look is ground.css alone: its markup carries only the dust's values (style:--mote-*, and
// its clock, style:--dust-clock).
// There its root takes no pointer events, and since they inherit, no rule for a class of Ground's may take them back.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import Ground from './Ground.svelte';

const source = readFileSync('src/lib/ui/Ground.svelte', 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const drawn = (render as (c: unknown) => { body: string })(Ground).body.replace(/<!--[\s\S]*?-->/g, '').trim();
const markup = source.replace(/<script[\s\S]*?<\/script>/g, '');
const FOCUSABLE = /<(?:a\s[^>]*\bhref|button|input|select|textarea|iframe|details|summary|audio|video|embed|object)\b|\b(?:tabindex|contenteditable|autofocus)\b/i;

it('its root is aria-hidden and holds nothing focusable', () => {
	expect(drawn).toMatch(/^<div class="ground" aria-hidden="true">[\s\S]*<\/div>$/);
	// As the server draws it, and everything its markup can draw once hydrated.
	expect(drawn).not.toMatch(FOCUSABLE);
	expect(markup).not.toMatch(FOCUSABLE);
});

it('takes no pointer events, and nothing in it takes them back', () => {
	expect(markup, 'its look is ground.css alone').not.toMatch(/<style\b|\sstyle=|\sstyle:(?!--mote-|--dust-clock\b)/);
	const classes = [...new Set([...source.matchAll(/\bclass="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)))];
	expect(classes).toContain('ground');
	const css = ['app.css', ...readdirSync('src/styles').filter((f) => f.endsWith('.css')).map((f) => `styles/${f}`)]
		.map((f) => readFileSync(`src/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''))
		.join('\n');
	// Innermost blocks: a rule inside an @media is read as its own selector and declarations.
	const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), decls: m[2] }));
	const mine = rules.filter((r) => classes.some((c) => new RegExp(String.raw`\.${c}(?![\w-])`).test(r.selector)));
	const pointer = (decls: string) => [...decls.matchAll(/(?:^|;)\s*pointer-events\s*:\s*([^;]+)/g)].map((m) => m[1].trim());
	expect(mine.some((r) => r.selector === '.ground' && pointer(r.decls).includes('none'))).toBe(true);
	expect(mine.flatMap((r) => pointer(r.decls).filter((v) => v !== 'none').map((v) => `${r.selector} { pointer-events: ${v} }`))).toEqual([]);
});
