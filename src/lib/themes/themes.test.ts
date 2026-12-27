import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checksOf, coloursOf, contrast, COLOURS, DEPS, GROUND, groundOf, HARMONIES, KEYS, MODES, otherKeys, suggest, toneOf, worstGround, type Key, type Mode, type ThemeDef } from './model.ts';
import { PRESETS, STONE, presetOf } from './presets.ts';
import { barsOf, tokensOf, themeCss } from './css.ts';
import { copyOf, defOf, isKept, keptOf, lookOf, merged, readableColour, themeById, unique, wellFormed, withBack, withColour, withGround, withLock, withSuggestion, withWorkedOut, type CustomTheme } from './custom.ts';

// tokens.css's light :root and its dark block, as name → value.
function blocks(): Record<Mode, Record<string, string>> {
	const css = readFileSync('src/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
	const body = (from: number) => {
		const open = css.indexOf('{', from);
		let depth = 0;
		for (let i = open; i < css.length; i++) {
			if (css[i] === '{') depth++;
			else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
		}
		throw new Error('unclosed');
	};
	const decls = (text: string) => Object.fromEntries([...text.matchAll(/([\w-]+)\s*:\s*([^;{}]+?)\s*;/g)].map((m) => [m[1], m[2].replace(/\s+/g, ' ')]));
	const light = decls(body(css.indexOf(':root {')));
	const media = css.indexOf('@media (prefers-color-scheme: dark)');
	const dark = decls(body(css.indexOf(':root {', media)));
	return { light, dark: { ...light, ...dark } };
}
const TOKENS = blocks();
/** A token's value with every var() it is only a name for read through. */
const resolve = (v: string, mode: Mode): string => {
	const ref = /^var\((--[\w-]+)\)$/.exec(v);
	return ref && ref[1] in TOKENS[mode] && !/-grain-(?:light|dark)$/.test(ref[1]) ? resolve(TOKENS[mode][ref[1]], mode) : v;
};

describe('Stone', () => {
	it('is tokens.css, every token in both modes', () => {
		for (const mode of MODES) {
			const ours = tokensOf(coloursOf(presetOf(STONE)!, mode), mode);
			const theirs = Object.fromEntries(Object.keys(ours).map((k) => [k, resolve(TOKENS[mode][k] ?? '(not in tokens.css)', mode)]));
			expect(Object.fromEntries(Object.entries(ours).map(([k, v]) => [k, resolve(v, mode)])), mode).toEqual(theirs);
		}
	});
	it('as the device has it, adds nothing to the page', () => {
		expect(themeCss({ id: STONE, scheme: 'device', def: presetOf(STONE)! })).toBe('');
		expect(themeCss({ id: STONE, scheme: 'dark', def: presetOf(STONE)! })).toContain('font-palette:--pixels-dark');
	});
});

describe('a theme always light or always dark', () => {
	it('sets every token tokens.css changes for dark, so the device’s own never shows through', () => {
		const css = readFileSync('src/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
		const media = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
		const darkNames = [...media.slice(0, media.indexOf('}\n}')).matchAll(/^\s*([\w-]+)\s*:/gm)].map((m) => m[1]);
		const ours = Object.keys(tokensOf(coloursOf(presetOf('tide')!, 'dark'), 'dark'));
		expect(darkNames.filter((n) => !ours.includes(n))).toEqual([]);
	});
	it('is one mode, with no media query on the device’s', () => {
		const css = themeCss({ id: 'tide', scheme: 'light', def: presetOf('tide')! });
		expect(css).not.toContain('prefers-color-scheme');
		expect(css).toContain('color-scheme:light');
		expect(css).toContain('font-palette:normal');
	});
	it('gives way to the device’s forced colours and More contrast, after its own', () => {
		const css = themeCss({ id: 'tide', scheme: 'device', def: presetOf('tide')! });
		expect(css.indexOf('prefers-contrast: more')).toBeGreaterThan(css.indexOf('prefers-color-scheme: dark'));
		expect(css).toMatch(/forced-colors: active\)\{:root:root\{--ground-dots:none/);
	});
	it('More contrast takes the grain and the corners and leaves the pattern and the dust, so every word reads better', () => {
		const strip = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[^]*?\*\//g, '');
		const inBlock = (css: string) => css.split('@media (prefers-contrast: more)')[1].split('@media')[0];
		for (const css of [strip('src/tokens.css'), themeCss({ id: 'tide', scheme: 'device', def: presetOf('tide')! })])
			expect([...inBlock(css).matchAll(/(--[\w-]+): ?none/g)].map((m) => m[1])).toEqual(['--ground-grain', '--surface-grain', '--ground-vignette']);
		expect(inBlock(strip('src/styles/ground.css'))).toMatch(/^\s*\{\s*\.vignette \{ display: none; \}\s*\}\s*$/);
		for (const p of PRESETS)
			for (const mode of MODES) {
				const c = coloursOf(p, mode);
				const g = groundOf(p);
				const [usual, more] = [g, { ...g, grain: false, corners: false }].map((on) => worstGround(c.page, c.dots, c.corners, on));
				for (const word of ['text', 'quiet', 'accentText'] as const) expect(contrast(c[word], more), `${p.id} ${mode} ${word}`).toBeGreaterThanOrEqual(contrast(c[word], usual));
			}
	});
	it('is for the screen: paper is black on white in every theme', () => {
		for (const scheme of ['device', 'light', 'dark'] as const) expect(themeCss({ id: 'tide', scheme, def: presetOf('tide')! })).toMatch(/^@media screen\{:root:root\{[^]*\}\}$/);
	});
	it('High contrast has a plain ground', () => {
		const t = tokensOf(coloursOf(presetOf('contrast')!, 'light'), 'light', groundOf(presetOf('contrast')!));
		expect([t['--ground-dots'], t['--ground-grain'], t['--ground-vignette']]).toEqual(['none', 'none', 'none']);
	});
});

describe('the bar over the page', () => {
	it('is the page’s colour, for the device’s light and dark or the one it always is', () => {
		const def = presetOf('tide')!;
		const [light, dark] = MODES.map((m) => coloursOf(def, m).page);
		expect(barsOf({ scheme: 'device', def })).toEqual([
			{ colour: light, media: '(prefers-color-scheme: light)' },
			{ colour: dark, media: '(prefers-color-scheme: dark)' }
		]);
		expect(barsOf({ scheme: 'dark', def })).toEqual([{ colour: dark }]);
	});
});

describe('the ground', () => {
	const stone = presetOf(STONE)!;
	// A light lilac page in dark mode, with Dusk's dark card and pale text still on it.
	const lilac: ThemeDef = { ...stone, dark: { keys: { page: '#c89bcb', card: '#1c1526', text: '#f1ebf8', accent: '#7a3f8a' } } };
	const dark = (def: ThemeDef) => tokensOf(coloursOf(def, 'dark'), 'dark', groundOf(def));
	it('goes as every preset’s page does: light’s on its light page, dark’s on its dark one', () => {
		for (const p of PRESETS) for (const mode of MODES) expect(toneOf(coloursOf(p, mode).page), `${p.id} ${mode}`).toBe(mode);
	});
	it('is dots, grain, corners and dust, shadows as the page, round, unless a theme says otherwise; plain is the page alone', () => {
		expect(groundOf(stone)).toEqual(GROUND);
		expect(groundOf(presetOf('contrast')!)).toEqual({ ...GROUND, pattern: 'none', grain: false, corners: false });
		expect(groundOf({ plain: true, ground: { pattern: 'grid' } }).pattern).toBe('grid');
	});
	it('a light page in dark mode takes light’s soft shadows and strengths, not dark’s heavy ones', () => {
		const t = dark(lilac);
		const light = tokensOf(coloursOf(stone, 'light'), 'light');
		expect(t['--shadow-float-mid']).toMatch(/^0 0 0 1px rgba\([\d, ]+0\.04\)/);
		expect(t['--ground-grain']).toBe('var(--ground-grain-light)');
		expect(t['--dust-high']).toBe(light['--dust-high']);
		expect(t['--ground-vignette']).toContain('0.07) 100%');
		// Its shadow, dots and corners are dark on it, though the text is pale.
		const c = coloursOf(lilac, 'dark');
		expect([c.shadow, c.dots]).toEqual(['#000000', '#000000']);
		expect(toneOf(c.corners)).toBe('dark');
	});
	it('shadows: flat is a line round each edge, soft and deep whatever the page', () => {
		const at = (shadows: 'flat' | 'soft' | 'deep') => tokensOf(coloursOf(stone, 'light'), 'light', { ...GROUND, shadows });
		const flat = at('flat');
		expect(flat['--shadow-float-mid']).toBe(`0 0 0 1px ${coloursOf(stone, 'light').line}`);
		expect(flat['--shadow-land']).toBe('none');
		expect(at('soft')['--shadow-float-mid']).toBe(tokensOf(coloursOf(stone, 'light'), 'light')['--shadow-float-mid']);
		expect(at('deep')['--shadow-float-mid']).toMatch(/0\.65\)/);
	});
	it('pattern, grain, corners, dust and rounding each paint as chosen', () => {
		const t = tokensOf(coloursOf(stone, 'light'), 'light', { pattern: 'grid', grain: false, corners: false, dust: false, shadows: 'page', round: 'rounder' });
		expect(t['--ground-dots']).toMatch(/^conic-gradient\(/);
		expect([t['--ground-grain'], t['--surface-grain'], t['--ground-vignette'], t['--ground-dust']]).toEqual(['none', 'none', 'none', 'none']);
		expect([t['--radius-card'], t['--radius-control'], t['--radius-inset']]).toEqual(['16px', '12px', '9px']);
		expect(tokensOf(coloursOf(stone, 'light'), 'light', { ...GROUND, round: 'square' })['--radius-card']).toBe('4px');
	});
	it('words are read at the worst pixel of the ground there is: the page alone when it has nothing on it', () => {
		const c = coloursOf(stone, 'light');
		expect(worstGround(c.page, c.dots, c.corners, { ...GROUND, pattern: 'none', grain: false, corners: false })).toBe(c.page);
		expect(worstGround(c.page, c.dots, c.corners, { ...GROUND, pattern: 'grid' })).not.toBe(worstGround(c.page, c.dots, c.corners));
	});
});

describe('Suggest the rest', () => {
	const keepOf = (ks: Key[]) => Object.fromEntries(ks.map((k) => [k, true])) as Partial<Record<Key, boolean>>;
	const SETS: Key[][] = [[], ['page'], ['accent'], ['card'], ['text'], ['page', 'accent'], ['page', 'card'], ['card', 'accent'], ['page', 'card', 'text']];
	it.each(PRESETS.map((p) => [p.name, p] as const))('from a copy of %s, keeps what is locked and every suggestion reads, all five ways round', (_, p) => {
		const bad: string[] = [];
		for (const mode of MODES)
			for (const ks of SETS)
				for (let n = 0; n < HARMONIES.length; n++) {
					let c = copyOf(p, 'Mine');
					for (const k of KEYS) c = withLock(c, mode, k, ks.includes(k));
					const out = withSuggestion(c, mode, n);
					for (const k of ks) expect(out.theme[mode].keys[k]).toBe(p[mode].keys[k]);
					const fails = checksOf(defOf(out.theme), mode).filter((x) => x.ratio < x.min);
					if (fails.length) bad.push(`${mode} keep ${ks.join('+') || 'none'} n${n}: ${fails.map((x) => `${x.fg}/${x.bg} ${x.ratio}`).join(', ')}`);
				}
		expect(bad).toEqual([]);
	});
	it('keeps what is kept, as it is', () => {
		const tide = presetOf('tide')!;
		for (const ks of SETS) {
			const out = suggest(tide.dark.keys, keepOf(ks), 'dark', 3);
			for (const k of ks) expect(out.keys[k]).toBe(tide.dark.keys[k]);
		}
	});
	it('each way round is its own', () => {
		const tide = presetOf('tide')!;
		const all = HARMONIES.map((_, n) => JSON.stringify(suggest(tide.light.keys, keepOf(['page', 'accent']), 'light', n).keys));
		expect(new Set(all).size).toBe(HARMONIES.length);
	});
	it('mends a light page in dark mode: Card and Text picked to go with your Page and Accent', () => {
		let c = copyOf(presetOf('dusk')!, 'Orchid');
		c = withColour(withColour(c, 'dark', 'page', '#c89bcb'), 'dark', 'accent', '#7a3f8a');
		expect(checksOf(defOf(c), 'dark').some((k) => k.ratio < k.min)).toBe(true);
		expect(keptOf(c, 'dark')).toEqual({ page: true, card: false, text: false, accent: true });
		const out = withSuggestion(c, 'dark', 0);
		expect([out.open, out.kept]).toEqual([['card', 'text'], ['page', 'accent']]);
		expect(out.theme.dark.keys.page).toBe('#c89bcb');
		expect(out.theme.dark.sug).toEqual({ card: true, text: true });
		expect(checksOf(defOf(out.theme), 'dark').filter((k) => k.ratio < k.min)).toEqual([]);
		// Suggested ones stay open, so the next way round changes them again; light is as it was.
		expect(keptOf(out.theme, 'dark')).toEqual({ page: true, card: false, text: false, accent: true });
		expect(out.theme.light).toEqual(c.light);
	});
	it('a lock keeps or opens a colour; picking one by hand, or putting it back, takes its lock and suggestion off', () => {
		let c = withLock(copyOf(presetOf('tide')!, 'Mine'), 'light', 'card', true);
		expect(isKept(c, 'light', 'card')).toBe(true);
		c = withSuggestion(c, 'light', 1).theme;
		expect(c.light.keys.card).toBe(presetOf('tide')!.light.keys.card);
		c = withLock(withColour(c, 'light', 'page', '#eeeeff'), 'light', 'page', false);
		expect(isKept(c, 'light', 'page')).toBe(false);
		c = withSuggestion(c, 'light', 0).theme;
		expect(c.light.sug?.page).toBe(true);
		c = withColour(c, 'light', 'page', '#f0f0f0');
		expect([c.light.sug?.page, c.light.lock?.page, isKept(c, 'light', 'page')]).toEqual([undefined, undefined, true]);
		c = withBack(withSuggestion(c, 'light', 2).theme, 'light', 'text');
		expect(c.light.sug?.text).toBeUndefined();
	});
});

const fails = (def: ThemeDef, mode: Mode) => checksOf(def, mode).filter((c) => c.ratio < c.min).map((c) => `${mode} ${c.fg} on ${c.bg} ${c.ratio} (needs ${c.min})`);

describe('every theme', () => {
	it('has thirteen, each with its own id and name', () => {
		expect(PRESETS).toHaveLength(13);
		expect(new Set(PRESETS.map((p) => p.id)).size).toBe(13);
		expect(new Set(PRESETS.map((p) => p.name)).size).toBe(13);
	});
	it.each(PRESETS.map((p) => [p.name, p] as const))('%s reads in both modes, at the ground’s worst pixel', (_, p) => {
		expect([...fails(p, 'light'), ...fails(p, 'dark')]).toEqual([]);
	});
	it('High contrast’s words reach 7', () => {
		for (const mode of MODES) expect(checksOf(presetOf('contrast')!, mode).filter((c) => c.min === 7)).toHaveLength(10);
	});
	it('sets only real colours, as #rrggbb', () => {
		for (const p of PRESETS)
			for (const mode of MODES) {
				for (const [k, v] of Object.entries({ ...p[mode].keys, ...p[mode].set })) {
					expect(COLOURS, `${p.id} ${k}`).toContain(k);
					expect(v, `${p.id} ${k}`).toMatch(/^#[0-9a-f]{6}$/);
				}
			}
	});
	it.each(PRESETS.filter((p) => !p.light.set && !p.dark.set).map((p) => [p.name, p] as const))('%s: each mode worked out from the other reads', (_, p) => {
		for (const from of MODES) {
			const to: Mode = from === 'light' ? 'dark' : 'light';
			const def: ThemeDef = { ...p, [to]: { keys: otherKeys(p[from].keys, to, p.min) } };
			expect(fails(def, to), `${to} from ${from}`).toEqual([]);
		}
	});
});

describe('a theme of your own', () => {
	const tide = presetOf('tide')!;
	const stone = presetOf(STONE)!;
	it('starts as a copy, painted the same, and not changed', () => {
		const c = copyOf(stone, 'My theme');
		expect(c.id).toMatch(/^mine-[a-z0-9]{8}$/);
		expect({ fromId: c.fromId, fromName: c.fromName }).toEqual({ fromId: STONE, fromName: 'Stone' });
		for (const mode of MODES) expect(coloursOf(defOf(c), mode)).toEqual(coloursOf(stone, mode));
		expect(c.light.set).toEqual({});
	});
	it('reads a stored theme only in the shape every part can paint', () => {
		const c = withColour(copyOf(presetOf('tide')!, 'Lagoon'), 'dark', 'quiet', '#a0b0c0');
		expect(wellFormed(c)).toBe(true);
		expect(wellFormed(JSON.parse(JSON.stringify(c)))).toBe(true);
		const broken = (f: (x: Record<string, any>) => void) => {
			const x = JSON.parse(JSON.stringify(c));
			f(x);
			return wellFormed(x);
		};
		expect(broken((x) => delete x.dark)).toBe(false);
		expect(broken((x) => (x.light.keys.page = 'red'))).toBe(false);
		expect(broken((x) => (x.dark.set.sparkle = '#ffffff'))).toBe(false);
		expect(broken((x) => (x.id = 'tide'))).toBe(false);
		expect(broken((x) => delete x.base.light)).toBe(false);
		expect(broken((x) => (x.ground.pattern = 'stripes'))).toBe(false);
		expect(broken((x) => (x.ground.sparkle = true))).toBe(false);
		expect(broken((x) => (x.light.lock = { page: 'yes' }))).toBe(false);
		expect(broken((x) => (x.light.sug = { glow: true }))).toBe(false);
		// One stored before there was a ground has its first theme's.
		expect(broken((x) => delete x.ground)).toBe(true);
		expect(wellFormed(withSuggestion(withLock(c, 'light', 'page', true), 'light', 0).theme)).toBe(true);
		expect([null, 'x', [], 3].map(wellFormed)).toEqual([false, false, false, false]);
	});
	it('makes a colour readable where its ground moves with it: a pale text, whose dots follow it', () => {
		for (const mode of MODES) {
			const pale = withColour(copyOf(stone, 'Pale'), mode, 'text', mode === 'light' ? '#c0c0c0' : '#3a3a3a');
			expect(checksOf(defOf(pale), mode).some((k) => k.fg === 'text' && k.ratio < k.min)).toBe(true);
			const to = readableColour(pale, mode, 'text');
			expect(to).toMatch(/^#[0-9a-f]{6}$/);
			const fixed = checksOf(defOf(withColour(pale, mode, 'text', to!)), mode).filter((k) => k.fg === 'text');
			expect(fixed.filter((k) => k.ratio < k.min)).toEqual([]);
		}
		// Already readable: as it is.
		expect(readableColour(copyOf(stone, 'Same'), 'light', 'text')).toBe('#1c1917');
	});
	it('keeps its ground: copied with the one it came from, each part changed on its own', () => {
		expect(copyOf(presetOf('contrast')!, 'Plain').ground).toEqual(groundOf(presetOf('contrast')!));
		const c = withGround(copyOf(tide, 'Mine'), 'shadows', 'flat');
		expect(groundOf(defOf(c))).toEqual({ ...GROUND, shadows: 'flat' });
		expect(copyOf(c, 'Again').ground).toEqual(c.ground);
		expect(themeCss({ id: c.id, scheme: 'light', def: defOf(c) })).toContain(`--shadow-float-mid:0 0 0 1px ${coloursOf(defOf(c), 'light').line}`);
	});
	it('copied from one of yours, falls back to its preset and goes back to its colours', () => {
		const lagoon = withColour(copyOf(tide, 'Lagoon'), 'light', 'accent', '#5b4fd6');
		const copy = copyOf(lagoon, 'Lagoon copy');
		expect({ fromId: copy.fromId, fromName: copy.fromName }).toEqual({ fromId: 'tide', fromName: 'Lagoon' });
		expect(copy.base.light.keys.accent).toBe('#5b4fd6');
	});
	it('a new key lets what follows it follow again; what you set stays', () => {
		let c = copyOf(stone, 'Mine');
		c = withColour(c, 'light', 's1', '#123456');
		expect(c.light.inh.accentText).toBe('#1d4dd4');
		c = withColour(c, 'light', 'accent', '#7a2fd0');
		for (const d of DEPS.accent) expect(c.light.inh[d], d).toBeUndefined();
		expect(c.light.set.s1).toBe('#123456');
		expect(coloursOf(defOf(c), 'light').q1).not.toBe('#cde2fb');
		// The dark mode is its own.
		expect(c.dark.keys.accent).toBe('#60a5fa');
	});
	it('back puts one colour as the theme it started from had it', () => {
		let c = withColour(copyOf(stone, 'Mine'), 'light', 'quiet', '#444444');
		c = withBack(c, 'light', 'quiet');
		expect(c.light.set.quiet).toBeUndefined();
		expect(merged(c.light).quiet).toBe('#5f5954');
		// A key back, with the other keys as they were, brings back what follows it.
		c = withBack(withColour(c, 'light', 'accent', '#7a2fd0'), 'light', 'accent');
		expect(merged(c.light).accentText).toBe('#1d4dd4');
		expect(coloursOf(defOf(c), 'light')).toEqual(coloursOf(stone, 'light'));
	});
	it('working out one mode from the other replaces its colours, but Done and its words', () => {
		const c = withWorkedOut(copyOf(presetOf('contrast')!, 'Mine'), 'light');
		expect(c.dark.keys).toEqual(otherKeys(presetOf('contrast')!.light.keys, 'dark', 7));
		expect(c.dark.inh).toEqual({ good: '#2fd22f', onGood: '#000000' });
		expect(c.light).toEqual(copyOf(presetOf('contrast')!, 'x').light);
	});
	it('names: My theme, then My theme 2', () => {
		const a = { ...copyOf(stone, 'My theme') };
		expect(unique([a], 'My theme')).toBe('My theme 2');
		expect(unique([a, { ...a, name: 'My theme 2' }], 'My theme')).toBe('My theme 3');
		expect(unique([], 'x'.repeat(50))).toHaveLength(40);
	});
	it('a theme id that is gone paints Stone', () => {
		expect(themeById('mine-gone0000', []).id).toBe(STONE);
		const mine: CustomTheme = copyOf(tide, 'Lagoon');
		expect(lookOf({ theme: mine.id, themes: [mine] })).toMatchObject({ id: mine.id, scheme: 'device' });
		expect(lookOf({})).toMatchObject({ id: STONE, scheme: 'device' });
	});
	it('works with the four keys of every theme', () => {
		for (const p of PRESETS) for (const mode of MODES) expect(Object.keys(p[mode].keys)).toEqual([...KEYS]);
	});
});

it('contrast is WCAG’s', () => {
	expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
	expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
});
