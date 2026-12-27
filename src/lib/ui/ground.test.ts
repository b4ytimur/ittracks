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

it('shows inside the sides of a phone’s page at any width: a column of dots, and half of the dust', () => {
	const strip = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
	const [app, tokens, ground] = ['src/app.css', 'src/tokens.css', 'src/styles/ground.css'].map(strip);
	const px = (name: string) => Number(tokens.match(new RegExp(String.raw`--${name}: calc\((\d+) \* var\(--pitch\)\)`))![1]) * 4;
	const radius = Number(tokens.match(/max-width: 39\.99rem\) \{\s*:root \{ --ground-dot: ([\d.]+)px/)![1]) + 0.5;
	// As many whole pitches as fit from the page's left edge, so the first and the last dot stand half a pitch from it.
	expect(app).toMatch(/max-width: 39\.99rem\) \{ body \{ background-repeat: round repeat, repeat; background-position: 0 0;/);
	const [pitch, side] = [px('space-section'), px('space-group')];
	const cut: number[] = [];
	for (let w = 320; w < 640; w++) if (w / Math.round(w / pitch) / 2 + radius > side || w / Math.round(w / pitch) / 2 < radius) cut.push(w);
	expect(cut).toEqual([]);
	const phone = ground.slice(ground.indexOf('@media (max-width: 39.99rem)'));
	// Under the cards' shadow a dot is drawn twice: the same pattern, laid out as body's, kept to the two sides.
	const twice = phone.match(/\.ground::before[^{]*\{([^}]*)\}/)![1];
	expect(twice).toMatch(/background: var\(--ground-dots\) 0 var\(--ground-from, 0\) \/ var\(--ground-pitch\) var\(--ground-pitch\) round repeat;/);
	expect(twice).toMatch(/clip-path: polygon\([^;]*var\(--space-group\)[^;]*calc\(100% - var\(--space-group\)\)/);
	for (const path of ['a', 'b']) expect(phone).toMatch(new RegExp(String.raw`\.mote\[data-path='${path}'\]:not\(\[data-soft\]\) \{ left: [^;]*var\(--space-group\)`));
});

it('carries on past a phone’s page at both ends, without making it longer', () => {
	const css = readFileSync('src/styles/ground.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
	const phone = css.slice(css.indexOf('@media (max-width: 39.99rem)'));
	const rule = (selector: string) => phone.split(`\t${selector} {`)[1].split('}')[0];
	expect(drawn).toContain('<div class="ends"><div></div><div></div></div>');
	expect(css.slice(0, css.indexOf('@media (max-width: 39.99rem)'))).toMatch(/\.ends \{ display: none; \}/);
	// Contained, what stands past the page is no part of what it scrolls; on layers of their own, the page doesn't cut them off.
	expect(rule('.ends')).toMatch(/contain: layout;/);
	expect(rule('.ends > div')).toMatch(/will-change: transform;/);
	// Body's two layers in body's order, from a bottom edge that is a whole number of pitches from the page's top.
	expect(rule('.ends > div')).toMatch(/background: var\(--ground-dots\) 0 100% \/ var\(--ground-pitch\) var\(--ground-pitch\) round repeat padding-box, var\(--ground-grain\) 0 100% \/ 256px 256px padding-box;/);
	expect(rule('.ends')).toMatch(/--past: calc\(\d+ \* var\(--ground-pitch\)\);/);
	expect(rule('.ends > :last-child')).toMatch(/bottom: calc\(100% - round\(up, 100%, var\(--ground-pitch\)\) - var\(--past\)\);/);
});
