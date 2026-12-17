// A theme as the page's tokens. Stone as the device has it is tokens.css itself, so it adds nothing; any other theme, or
// one always light or always dark, is a <style> the root layout writes into the head, so the page is painted in it from
// its first frame. Its rules are :root:root, so they hold over tokens.css's own wherever the browser puts that, and the
// device's forced colours, More contrast and Reduced transparency take the ground away after them as tokens.css does.
import { coloursOf, CORNERS, DOTS, rgba, type Colours, type Mode, type Scheme, type ThemeDef } from './model.ts';
import { STONE } from './presets.ts';

/** tokens.css's shadows, each with its colour taken out: a theme gives it (shadow). */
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
/** The dust's brightness, each mode's own (ground.css reads it). */
const DUST: Record<Mode, Record<string, string>> = {
	light: { '--dust-low': '0.12', '--dust-high': '0.35', '--dust-soft-low': '0.06', '--dust-soft-high': '0.18' },
	dark: { '--dust-low': '0.2', '--dust-high': '0.7', '--dust-soft-low': '0.05', '--dust-soft-high': '0.12' }
};
const VIGNETTE = 'radial-gradient(ellipse 75% 65% at 50% 38%, ';

/** One mode's tokens, by name, as tokens.css writes them. `plain`: no dots, grain or vignette. */
export function tokensOf(c: Colours, mode: Mode, plain = false): Record<string, string> {
	const L = mode === 'light';
	const shadows = Object.fromEntries(Object.entries(SHADOWS[mode]).map(([name, layers]) => [name, layers.map(([at, a]) => `${at} ${rgba(c.shadow, a)}`).join(', ')]));
	return {
		'color-scheme': mode,
		'--surface-page': c.page,
		'--surface-raised': c.card,
		'--surface-lifted': c.lifted,
		'--surface-hover': c.hover,
		'--surface-tint': c.hover,
		'--surface-sunken': c.sunken,
		'--ground-dots': plain ? 'none' : `radial-gradient(circle, ${rgba(c.dots, DOTS[mode])} 1px, transparent 1.5px)`,
		'--ground-grain': plain ? 'none' : `var(--ground-grain-${mode})`,
		'--surface-grain': plain ? 'none' : `var(--surface-grain-${mode})`,
		'--ground-vignette': plain ? 'none' : L ? `${VIGNETTE}${rgba(c.corners, 0)} 50%, ${rgba(c.corners, CORNERS.light)} 100%)` : `${VIGNETTE}transparent 40%, ${rgba(c.corners, CORNERS.dark)} 100%)`,
		'--ground-speck': c.dust,
		...DUST[mode],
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
		'--on-seq-3': L ? 'var(--ink-inverse)' : 'var(--ink)',
		'--chart-grid': c.grid,
		...shadows
	};
}

const block = (selector: string, tokens: Record<string, string>) => `${selector}{${Object.entries(tokens).map(([k, v]) => `${k}:${v}`).join(';')}}`;
const NO_GROUND = { '--ground-dots': 'none', '--ground-grain': 'none', '--surface-grain': 'none', '--ground-vignette': 'none' };
/** tokens.css's preference blocks again, after the theme's, so they win over it as they win over Stone. */
const PREFERENCES =
	`@media (forced-colors: active){${block(':root:root', NO_GROUND)}}` +
	`@media (prefers-contrast: more){${block(':root:root', NO_GROUND)}}` +
	`@media (prefers-reduced-transparency: reduce){${block(':root:root', { '--ground-grain': 'none', '--surface-grain': 'none', '--ground-vignette': 'none' })}}`;

/** The page's CSS for a theme and how light or dark it is: '' for Stone as the device has it. */
export function themeCss(look: { id: string; scheme: Scheme; def: ThemeDef }): string {
	if (look.id === STONE && look.scheme === 'device') return '';
	const of = (mode: Mode) => tokensOf(coloursOf(look.def, mode), mode, look.def.plain);
	// Always light or always dark: one mode, and the pixel type's greys with it (app.css follows the device otherwise).
	const css =
		look.scheme === 'device'
			? block(':root:root', of('light')) + `@media (prefers-color-scheme: dark){${block(':root:root', of('dark'))}}`
			: block(':root:root', { ...of(look.scheme), 'font-palette': look.scheme === 'dark' ? '--pixels-dark' : 'normal' });
	return css + PREFERENCES;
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
export const previewCss = (selector: string, def: ThemeDef, mode: Mode) => block(selector, { ...tokensOf(coloursOf(def, mode), mode, def.plain), ...MADE_OF });
