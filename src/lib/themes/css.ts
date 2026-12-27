// A theme as the page's tokens. Stone as the device has it is tokens.css itself, so it adds nothing; any other theme, or
// one always light or always dark, is a <style> the root layout writes into the head, so the page is painted in it from
// its first frame. Its rules are :root:root, so they hold over tokens.css's own wherever the browser puts that, and the
// device's forced colours, More contrast and Reduced transparency take from the ground after them what tokens.css takes.
import { coloursOf, CORNERS, DOTS, GRID, GROUND, groundOf, MODES, rgba, toneOf, type Colours, type Ground, type Mode, type Scheme, type ThemeDef } from './model.ts';
import { STONE } from './presets.ts';

/** tokens.css's shadows, each with its colour taken out (a theme gives it: shadow): soft as light's, deep as dark's. */
const SHADOWS: Record<Mode, Record<string, [string, number][]>> = {
	light: {
		'--shadow-lifted': [['0 0 0 1px', 0.06], ['0 1px 2px', 0.07], ['0 12px 24px', 0.09], ['0 36px 72px', 0.27]],
		'--shadow-float-high': [['0 0 0 1px', 0.05], ['0 1px 2px', 0.06], ['0 8px 16px', 0.07], ['0 24px 48px', 0.12]],
		'--shadow-float-mid': [['0 0 0 1px', 0.04], ['0 1px 2px', 0.05], ['0 5px 10px', 0.05], ['0 16px 32px', 0.08]],
		'--shadow-float-low': [['0 0 0 1px', 0.03], ['0 1px 2px', 0.04], ['0 3px 6px', 0.04], ['0 10px 20px', 0.06]],
		'--shadow-tile': [['0 1px 2px', 0.12], ['0 2px 6px', 0.06]],
		'--shadow-land': [['0 10px 24px', 0.1]]
	},
	dark: {
		'--shadow-lifted': [['0 0 0 1px', 0.75], ['0 2px 4px', 0.65], ['0 10px 20px', 0.55], ['0 36px 72px', 0.8]],
		'--shadow-float-high': [['0 0 0 1px', 0.7], ['0 1px 2px', 0.6], ['0 8px 16px', 0.5], ['0 28px 56px', 0.72]],
		'--shadow-float-mid': [['0 0 0 1px', 0.65], ['0 1px 2px', 0.55], ['0 6px 12px', 0.45], ['0 20px 40px', 0.62]],
		'--shadow-float-low': [['0 0 0 1px', 0.6], ['0 1px 2px', 0.5], ['0 4px 8px', 0.4], ['0 12px 24px', 0.55]],
		'--shadow-tile': [['0 1px 2px', 0.7], ['0 2px 6px', 0.45]],
		'--shadow-land': [['0 12px 30px', 0.75]]
	}
};
/** The dust's brightness over a light and a dark page (ground.css reads it). */
const DUST: Record<Mode, Record<string, string>> = {
	light: { '--dust-low': '0.12', '--dust-high': '0.35', '--dust-soft-low': '0.06', '--dust-soft-high': '0.18' },
	dark: { '--dust-low': '0.2', '--dust-high': '0.7', '--dust-soft-low': '0.05', '--dust-soft-high': '0.12' }
};
const VIGNETTE = 'radial-gradient(ellipse 75% 65% at 50% 38%, ';
/** The corners of cards, controls and wells, as square, round (tokens.css) or rounder. */
const ROUNDING: Record<Ground['round'], [string, string, string]> = { square: ['4px', '4px', '3px'], round: ['10px', '8px', '6px'], rounder: ['16px', '12px', '9px'] };

/** The shadows as deep as the ground says: soft or deep in the shadow's colour, or flat, each a line round its edge. */
function shadowsOf(c: Colours, g: Ground, tone: Mode): Record<string, string> {
	const depth = g.shadows === 'page' ? (tone === 'light' ? 'soft' : 'deep') : g.shadows;
	if (depth === 'flat') return Object.fromEntries(Object.keys(SHADOWS.light).map((name) => [name, name === '--shadow-land' ? 'none' : `0 0 0 1px ${c.line}`]));
	return Object.fromEntries(Object.entries(SHADOWS[depth === 'soft' ? 'light' : 'dark']).map(([name, layers]) => [name, layers.map(([at, a]) => `${at} ${rgba(c.shadow, a)}`).join(', ')]));
}

/** The pattern behind everything, in the dots' colour: a dot or the grid's corner at each pitch. */
function patternOf(c: Colours, g: Ground, tone: Mode): string {
	if (g.pattern === 'none') return 'none';
	if (g.pattern === 'grid') return `conic-gradient(from 90deg at 1px 1px, transparent 90deg, ${rgba(c.dots, GRID[tone])} 0)`;
	return `radial-gradient(circle, ${rgba(c.dots, DOTS[tone])} var(--ground-dot), transparent calc(var(--ground-dot) + 0.5px))`;
}

/**
 * One mode's tokens, by name, as tokens.css writes them, with the theme's ground (GROUND unless it says otherwise).
 * The ground's strengths and the shadows go as the page does, light or dark (toneOf), not as the mode's name.
 */
export function tokensOf(c: Colours, mode: Mode, g: Ground = GROUND): Record<string, string> {
	const tone = toneOf(c.page);
	const TL = tone === 'light';
	const [card, control, inset] = ROUNDING[g.round];
	return {
		'color-scheme': mode,
		'--surface-page': c.page,
		'--surface-raised': c.card,
		'--surface-lifted': c.lifted,
		'--surface-hover': c.hover,
		'--surface-tint': c.hover,
		'--surface-sunken': c.sunken,
		'--ground-dots': patternOf(c, g, tone),
		'--ground-grain': g.grain ? `var(--ground-grain-${tone})` : 'none',
		'--surface-grain': g.grain ? `var(--surface-grain-${tone})` : 'none',
		'--ground-vignette': !g.corners ? 'none' : TL ? `${VIGNETTE}${rgba(c.corners, 0)} 50%, ${rgba(c.corners, CORNERS.light)} 100%)` : `${VIGNETTE}transparent 40%, ${rgba(c.corners, CORNERS.dark)} 100%)`,
		'--ground-speck': c.dust,
		'--ground-dust': g.dust ? 'block' : 'none',
		...DUST[tone],
		'--ink': c.text,
		'--ink-muted': c.quiet,
		'--line': c.line,
		'--line-inset': c.inset,
		'--line-control': c.control,
		'--line-good': c.goodEdge,
		'--accent': c.accent,
		'--accent-ink': c.accentText,
		'--on-accent': c.onAccent,
		'--focus-ring': c.focus,
		'--danger': c.danger,
		'--warn': c.warn,
		'--good': c.good,
		'--on-good': c.onGood,
		'--scrim': rgba(c.scrim, 0.35),
		...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`--series-${n}`, c[`s${n}` as keyof Colours]])),
		...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`--seq-${n}`, c[`q${n}` as keyof Colours]])),
		'--on-seq-3': mode === 'light' ? 'var(--ink-inverse)' : 'var(--ink)',
		'--chart-grid': c.grid,
		...shadowsOf(c, g, tone),
		'--radius-card': card,
		'--radius-control': control,
		'--radius-inset': inset
	};
}

const block = (selector: string, tokens: Record<string, string>) => `${selector}{${Object.entries(tokens).map(([k, v]) => `${k}:${v}`).join(';')}}`;
/** What lies over the page and the cards, and dulls them: both grains and the corners. */
const NO_VEILS = { '--ground-grain': 'none', '--surface-grain': 'none', '--ground-vignette': 'none' };
/** tokens.css's preference blocks again, after the theme's, so they win over it as they win over Stone. */
const PREFERENCES =
	`@media (forced-colors: active){${block(':root:root', { '--ground-dots': 'none', ...NO_VEILS })}}` +
	`@media (prefers-contrast: more){${block(':root:root', NO_VEILS)}}` +
	`@media (prefers-reduced-transparency: reduce){${block(':root:root', NO_VEILS)}}`;

/** The page's CSS for a theme and how light or dark it is: '' for Stone as the device has it. On the screen only: paper is
 * black on white in every theme (tokens.css's print block). */
export function themeCss(look: { id: string; scheme: Scheme; def: ThemeDef }): string {
	if (look.id === STONE && look.scheme === 'device') return '';
	const of = (mode: Mode) => tokensOf(coloursOf(look.def, mode), mode, groundOf(look.def));
	// Always light or always dark: one mode, and the pixel type's greys with it (app.css follows the device otherwise).
	const css =
		look.scheme === 'device'
			? block(':root:root', of('light')) + `@media (prefers-color-scheme: dark){${block(':root:root', of('dark'))}}`
			: block(':root:root', { ...of(look.scheme), 'font-palette': look.scheme === 'dark' ? '--pixels-dark' : 'normal' });
	return `@media screen{${css}${PREFERENCES}}`;
}

/** What the bar over the page takes (theme-color: a phone's status bar, a browser's own): the page's colour, so it reads as
 * one with it, in each mode the page can be in. */
export function barsOf(look: { scheme: Scheme; def: ThemeDef }): { colour: string; media?: string }[] {
	if (look.scheme !== 'device') return [{ colour: coloursOf(look.def, look.scheme).page }];
	return MODES.map((mode) => ({ colour: coloursOf(look.def, mode).page, media: `(prefers-color-scheme: ${mode})` }));
}

/** tokens.css's tokens made of other colours. On :root they are worked out there, so an element painted in another
 * theme sets them again to work them out from its own. */
const MADE_OF = {
	'--surface-inverse': 'var(--ink)',
	'--ink-inverse': 'var(--surface-page)',
	'--line-chosen': 'var(--ink)',
	'--shadow-popover': 'var(--shadow-lifted)',
	'--chosen-shadow': 'inset 0 0 0 var(--chosen-width) var(--line-chosen)'
};
/** One mode of a theme on one element and what is in it: the editor's preview. */
export const previewCss = (selector: string, def: ThemeDef, mode: Mode) => block(selector, { ...tokensOf(coloursOf(def, mode), mode, groundOf(def)), ...MADE_OF });
