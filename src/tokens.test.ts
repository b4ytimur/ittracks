// Every custom property the app uses is defined somewhere: an old or mistyped name draws nothing and says nothing.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('no var(--…) without a definition', () => {
	const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(svelte|css|ts|html)$/.test(f) && !f.endsWith('.test.ts'));
	const all = files.map((f) => [f, readFileSync(`src/${f}`, 'utf8')] as const);
	const defined = new Set(all.flatMap(([, s]) => [...s.matchAll(/(?:^|[^\w(-])(?:style:)?(--[\w-]+)\s*[:=]/g)].map((m) => m[1])));
	const unknown = all.flatMap(([f, s]) => [...s.matchAll(/var\((--[\w-]*[\w])/g)].filter((m) => !defined.has(m[1])).map((m) => `${m[1]} in ${f}`));
	// `--series-${n}` is put together in code.
	expect(unknown.filter((x) => !x.startsWith('--series in'))).toEqual([]);
});

// tokens.css as rules, each with the preludes around it (`@media (…)`, then `:root`) and its declarations. Comments are
// read as space; braces and semicolons count only outside strings, parentheses and escapes, so none in a data-URI tile ends a rule.
type Rule = { preludes: string[]; decls: { prop: string; value: string }[] };
const PIECE = /"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|\/\*[\s\S]*?(?:\*\/|$)|(?:\\[\s\S]|[^"'/(){};,\\])+|[\s\S]/g;
const rulesOf = (css: string) => {
	const done: Rule[] = [];
	const open: Rule[] = [{ preludes: [], decls: [] }];
	let text = '';
	let parens = 0;
	for (const [piece] of css.matchAll(PIECE)) {
		const rule = open[open.length - 1];
		if (piece.startsWith('/*')) text += ' ';
		else if (parens > 0 || !/^[{};]$/.test(piece)) {
			parens = Math.max(0, parens + (piece === '(' ? 1 : piece === ')' ? -1 : 0));
			text += piece;
		} else {
			if (piece === '{') open.push({ preludes: [...rule.preludes, text.trim().replace(/\s+/g, ' ')], decls: [] });
			else {
				const d = /^\s*([\w-]+)\s*:([\s\S]*)$/.exec(text);
				if (d) rule.decls.push({ prop: d[1], value: d[2].trim() });
				if (piece === '}' && open.length > 1) done.push(open.pop()!);
			}
			text = '';
		}
	}
	return done;
};
const tokenRules = rulesOf(readFileSync('src/tokens.css', 'utf8'));

// --pitch is the one spacing length typed: every step, and the ground's dot pitch, is a number of pitches, so changing it changes them all.
it('spacing steps derive from --pitch', () => {
	const steps = tokenRules.flatMap((r) => r.decls).filter((d) => /^--(?:space-(?:tight|inline|group|section|page|indent)|handle-slot|ground-pitch)$/.test(d.prop));
	expect(steps.map((d) => d.prop).sort()).toEqual(['--ground-pitch', '--handle-slot', '--space-group', '--space-indent', '--space-inline', '--space-page', '--space-section', '--space-tight']);
	expect(steps.filter((d) => /\d(?:[a-z]+|%)/i.test(d.value)).map((d) => d.prop)).toEqual([]);
});

// The dark block re-declares, never adds: every property it sets, and every later :root block's (the 64rem width, the preference swaps), is set in light :root.
// tokens.css sets properties on :root alone, so no other selector can add one.
it('later :root blocks set only what light :root sets', () => {
	const roots = tokenRules.filter((r) => r.preludes.at(-1) === ':root');
	const light = roots.filter((r) => r.preludes.length === 1);
	const later = roots.filter((r) => r.preludes.length > 1);
	expect(light.length, `one top-level :root, found ${light.length}`).toBe(1);
	expect(tokenRules.filter((r) => r.decls.length && r.preludes.at(-1) !== ':root').map((r) => r.preludes.join(' ')), 'tokens.css sets properties on :root only').toEqual([]);
	const dark = later.filter((r) => r.preludes.some((p) => /prefers-color-scheme\s*:\s*dark\b/i.test(p))).map((r) => r.preludes.join(' '));
	expect(dark.length, `one dark :root block, found ${JSON.stringify(dark)}`).toBe(1);
	const lightProps = new Set(light[0].decls.map((d) => d.prop));
	expect(later.flatMap((r) => r.decls.filter((d) => !lightProps.has(d.prop)).map((d) => `${r.preludes.join(' ')} ${d.prop}`))).toEqual([]);
});

// An off shadow is 0 0 transparent: none is no layer, so a none in a shadow list voids the whole declaration. No --shadow-* value or layer is none, in any block.
it('no --shadow-* is none', () => {
	// A value's layers: split at commas outside parentheses and strings.
	const layers = (value: string) => {
		const out = [''];
		let parens = 0;
		for (const [piece] of value.replace(/\s*!\s*important\s*$/i, '').matchAll(PIECE)) {
			if (piece === ',' && parens === 0) out.push('');
			else {
				parens += piece === '(' ? 1 : piece === ')' ? -1 : 0;
				out[out.length - 1] += piece;
			}
		}
		return out.map((l) => l.trim());
	};
	const shadows = tokenRules.flatMap((r) => r.decls.filter((d) => d.prop.startsWith('--shadow-')).map((d) => ({ ...d, where: r.preludes.join(' ') })));
	expect(shadows.length).toBeGreaterThan(0);
	expect(shadows.filter((d) => layers(d.value).some((l) => /^none$/i.test(l))).map((d) => `${d.where} ${d.prop}: ${d.value}`)).toEqual([]);
});

// The desktop window and its Starting page open on the page's fill (desktop/window.js), so a dark system never sees a white
// or grey frame before the app paints. Its two colours are --surface-page's, light and dark, and it names no other colour.
it("the desktop window opens on --surface-page's two values", () => {
	const page = (dark: boolean) =>
		tokenRules
			.filter((r) => r.preludes.at(-1) === ':root' && (dark ? r.preludes.some((p) => /prefers-color-scheme\s*:\s*dark\b/i.test(p)) : r.preludes.length === 1))
			.flatMap((r) => r.decls)
			.findLast((d) => d.prop === '--surface-page')
			?.value.toLowerCase();
	const js = readFileSync('desktop/window.js', 'utf8');
	const fill = /\bPAGE_FILL\s*=\s*\{\s*light:\s*'(#[\da-f]+)',\s*dark:\s*'(#[\da-f]+)'\s*\}/i.exec(js);
	expect(fill, 'window.js sets PAGE_FILL = { light, dark }').not.toBeNull();
	expect({ light: fill![1].toLowerCase(), dark: fill![2].toLowerCase() }).toEqual({ light: page(false), dark: page(true) });
	const code = js.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); // a comment may name a colour in words
	expect([...code.matchAll(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|color)\(|\b(?:Canvas|white|black)\b/gi)].map((m) => m[0]), 'its only colours are PAGE_FILL').toEqual([fill![1], fill![2]]);
	expect(js).toMatch(/backgroundColor:\s*fill\(\)/);
	expect(js).toMatch(/background:\$\{PAGE_FILL\.light\}/);
	expect(js).toMatch(/@media \(prefers-color-scheme:dark\)\{body\{background:\$\{PAGE_FILL\.dark\}\}\}/);
});
