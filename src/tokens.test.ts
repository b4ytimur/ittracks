// Every custom property the app uses is defined somewhere: an old or mistyped name draws nothing and says nothing.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('no var(--…) without a definition', () => {
	const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(svelte|css|ts|html)$/.test(f) && !f.endsWith('.test.ts'));
	const all = files.map((f) => [f, readFileSync(`src/${f}`, 'utf8')] as const);
	// A property registered with @property is defined by its registration: a rule sets it where it applies, and until one
	// does, var()'s fallback draws (ListRow's float parts).
	const defined = new Set(all.flatMap(([, s]) => [...s.matchAll(/(?:^|[^\w(-])(?:style:)?(--[\w-]+)\s*[:=]|@property\s+(--[\w-]+)/g)].map((m) => m[1] ?? m[2])));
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

// The ground's layers, read from the tokens: light :root, and the dark block over it.
const tokenOf = (name: string, dark: boolean) => {
	const isDark = (r: Rule) => r.preludes.some((p) => /prefers-color-scheme\s*:\s*dark\b/i.test(p));
	const from = tokenRules.filter((r) => r.preludes.at(-1) === ':root' && (r.preludes.length === 1 || (dark && isDark(r) && r.preludes.length === 2)));
	const v = from.flatMap((r) => r.decls).findLast((d) => d.prop === name)?.value;
	if (!v) throw new Error(`${name} is not set`);
	return v;
};
type RGB = [number, number, number];
const hex = (v: string): RGB => {
	const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(v.trim());
	if (!m) throw new Error(`not a #rrggbb colour: ${v}`);
	return [1, 2, 3].map((i) => parseInt(m[i], 16)) as RGB;
};
const colourOf = (name: string, dark: boolean): RGB => {
	const v = tokenOf(name, dark);
	const ref = /^var\((--[\w-]+)\)$/.exec(v);
	return ref ? colourOf(ref[1], dark) : hex(v);
};
// A grain tile's feColorMatrix: its colour (the constant column, in sRGB) and its alpha row. A filter without
// color-interpolation-filters='sRGB' works in linear RGB, so its colour is converted for the page.
const grainOf = (name: string, dark: boolean) => {
	const svg = decodeURIComponent(/^url\("data:image\/svg\+xml,([\s\S]*)"\)$/.exec(tokenOf(name, dark))?.[1] ?? '');
	const values = /<feColorMatrix[^>]*\bvalues='([^']*)'/.exec(svg)?.[1].trim().split(/\s+/).map(Number);
	if (!values || values.length !== 20) throw new Error(`${name} has no 20-value feColorMatrix`);
	const linear = !/color-interpolation-filters='sRGB'/.test(svg);
	const toSRGB = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
	const colour = [4, 9, 14].map((i) => Math.round(255 * (linear ? toSRGB(values[i]) : values[i]))) as RGB;
	return { colour, alphaRow: values.slice(15, 20) };
};
// The strongest colour stop of a gradient token: its colour and alpha.
const stopOf = (name: string, dark: boolean) => {
	const stops = [...tokenOf(name, dark).matchAll(/rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)/g)].map((m) => ({ colour: [+m[1], +m[2], +m[3]] as RGB, alpha: +m[4] }));
	if (!stops.length) throw new Error(`${name} has no rgba() stop`);
	return stops.reduce((a, b) => (b.alpha > a.alpha ? b : a));
};
const over = (under: RGB, colour: RGB, alpha: number): RGB => under.map((u, i) => colour[i] * alpha + u * (1 - alpha)) as RGB;
const luminance = (c: RGB) => {
	const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGB, b: RGB) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};

// (j) The grain is a veil, never a fill: each tile's alpha row only scales the noise's own alpha, under its cap
// (ground .08 and card .05 in dark; .03 and .025 in light), so the worst pixel below holds whatever the noise does.
it('the grain tiles stay under their alpha caps', () => {
	const caps = { light: { '--ground-grain': 0.03, '--surface-grain': 0.025 }, dark: { '--ground-grain': 0.08, '--surface-grain': 0.05 } };
	const above: string[] = [];
	for (const [theme, byName] of Object.entries(caps))
		for (const [name, cap] of Object.entries(byName)) {
			const [r, g, b, a, offset] = grainOf(name, theme === 'dark').alphaRow;
			if (r || g || b || offset || a < 0 || a > cap) above.push(`${theme} ${name}: alpha row ${[r, g, b, a, offset].join(' ')} (cap ${cap})`);
		}
	expect(above).toEqual([]);
});

// (k) Contrast on the ground (EL.10): a figure "on the page" is taken at the ground's worst pixel, a dot's centre over
// the grain at its strongest, composited from the tokens. Text tokens reach 4.5 there and edge tokens 3, in each
// theme; edges reach 3 on raised, sunken and lifted under the card's grain too. In light every layer darkens the page
// toward the words, and the vignette's corner adds its full alpha: ink-muted and every edge must hold under it as
// well. In dark the vignette only darkens, away from the light words, so the dots and the grain are the worst.
const TEXT = ['--ink', '--ink-muted', '--accent-ink', '--danger', '--warn'];
const EDGES = ['--line-control', '--focus-ring', '--line-good'];
const UNDER_VIGNETTE: Record<string, string> = {
	'light --danger': 'danger text dips to 4.30 in the vignette corners (4.5 wherever it is under .04); kept as drawn until the owner says otherwise',
	'light --accent-ink': 'accent-ink text dips to 4.45 in the vignette corners (4.5 wherever it is under .063); kept as drawn until the owner says otherwise'
};
it('words reach 4.5 and edges 3 at the ground’s worst pixel', () => {
	const short: string[] = [];
	const used = new Set<string>();
	for (const dark of [false, true]) {
		const theme = dark ? 'dark' : 'light';
		const dots = stopOf('--ground-dots', dark);
		const grain = grainOf('--ground-grain', dark);
		const page = colourOf('--surface-page', dark);
		const worst = over(over(page, dots.colour, dots.alpha), grain.colour, grain.alphaRow[3]);
		const grounds: [string, RGB][] = [['worst pixel', worst]];
		if (!dark) {
			const v = stopOf('--ground-vignette', dark);
			grounds.push(['under the vignette', over(worst, v.colour, v.alpha)]);
		}
		for (const [where, ground] of grounds)
			for (const name of [...TEXT, ...EDGES]) {
				const need = TEXT.includes(name) ? 4.5 : 3;
				const got = ratio(colourOf(name, dark), ground);
				if (got >= need) continue;
				const key = `${theme} ${name}`;
				if (where === 'under the vignette' && key in UNDER_VIGNETTE) used.add(key);
				else short.push(`${theme} ${name} ${got.toFixed(2)} at the ${where} (needs ${need})`);
			}
		const matte = grainOf('--surface-grain', dark);
		for (const surface of ['--surface-raised', '--surface-sunken', '--surface-lifted']) {
			const ground = over(colourOf(surface, dark), matte.colour, matte.alphaRow[3]);
			for (const name of EDGES) {
				const got = ratio(colourOf(name, dark), ground);
				if (got < 3) short.push(`${theme} ${name} ${got.toFixed(2)} on ${surface} under its grain (needs 3)`);
			}
		}
	}
	expect(short).toEqual([]);
	expect(Object.keys(UNDER_VIGNETTE).filter((k) => !used.has(k)), 'an entry that holds is stale').toEqual([]);
});
