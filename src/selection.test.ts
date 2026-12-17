// Text selection (app.css): a drag across a screen selects nothing, so a press that wanders a little on a chip's words
// stays a press; what you write, and what you might copy, still selects.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync('src/app.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** Every declaration of the rules for this selector, together. */
const rules = (selector: RegExp) => [...css.matchAll(new RegExp(String.raw`(?:^|\n)${selector.source}\s*\{([^}]*)\}`, 'g'))].map((m) => m[1]).join(';');

it('a drag across the app selects nothing', () => {
	const body = rules(/body/);
	expect(body).toMatch(/(?:^|[\s;])user-select:\s*none/);
	expect(body).toMatch(/-webkit-user-select:\s*none/);
});

it('fields, notes and codes still select', () => {
	const m = css.match(/:where\(([^{]*)\)\s*\{([^}]*user-select:\s*text[^}]*)\}/);
	expect(m?.[2]).toMatch(/-webkit-user-select:\s*text/);
	const kept = m?.[1].split(',').map((s) => s.trim()) ?? [];
	for (const s of ['input', 'textarea', '.md', 'pre', 'code']) expect(kept).toContain(s);
	expect(kept.some((s) => s.startsWith('[contenteditable]'))).toBe(true);
});
