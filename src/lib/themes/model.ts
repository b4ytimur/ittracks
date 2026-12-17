// A theme's colours: four keys per mode (page, card, text, accent) work out every other colour, and a theme may set any
// of them itself. Settings' Theme line, the editor and the page's own paint (css.ts) all read them from here.

export type Mode = 'light' | 'dark';
/** Light or dark: as the device is, or always one. */
export type Scheme = 'device' | Mode;
export const MODES: Mode[] = ['light', 'dark'];

/** The four colours every other one follows. */
export const KEYS = ['page', 'card', 'text', 'accent'] as const;
export type Key = (typeof KEYS)[number];

/** Every colour a theme has, in the order the editor lists them, with the plain name it goes by there. */
export const GROUPS = [
	['The ground', [['page', 'Page'], ['dots', 'Dots'], ['dust', 'Dust'], ['corners', 'Corners']]],
	['Cards', [['card', 'Card'], ['lifted', 'Held card'], ['sunken', 'Tracks and wells'], ['hover', 'Under the pointer']]],
	['Words', [['text', 'Text'], ['quiet', 'Quiet text']]],
	['Lines', [['line', 'Line'], ['inset', 'Inner line'], ['control', 'A control’s edge']]],
	['Acts', [['accent', 'Accent'], ['accentText', 'Links and quiet acts'], ['onAccent', 'Words on the accent'], ['focus', 'Focus ring']]],
	['What things say', [['good', 'Done'], ['goodEdge', 'Done’s edge'], ['onGood', 'Words on done'], ['warn', 'Warning'], ['danger', 'Delete and errors']]],
	['Charts', [['s1', 'Series 1'], ['s2', 'Series 2'], ['s3', 'Series 3'], ['s4', 'Series 4'], ['s5', 'Series 5'], ['s6', 'Series 6'], ['s7', 'Series 7'], ['s8', 'Series 8'], ['q1', 'Scale 1'], ['q2', 'Scale 2'], ['q3', 'Scale 3'], ['q4', 'Scale 4'], ['q5', 'Scale 5'], ['grid', 'Chart grid']]],
	['Depth', [['shadow', 'Shadow'], ['scrim', 'Behind a sheet']]]
] as const;
export type Colour = (typeof GROUPS)[number][1][number][0];
export const COLOURS = GROUPS.flatMap((g) => g[1].map((r) => r[0])) as Colour[];
export const NAME = Object.fromEntries(GROUPS.flatMap((g) => g[1].map((r) => [r[0], r[1]]))) as Record<Colour, string>;
export const isKey = (c: string): c is Key => (KEYS as readonly string[]).includes(c);

export type Keys = Record<Key, string>;
/** Colours a theme (or the person) set itself, which win over the ones the keys work out. */
export type Picked = Partial<Record<Colour, string>>;
export type Colours = Record<Colour, string>;
export interface ModeDef {
	keys: Keys;
	set?: Picked;
}
/** What a theme paints: its two modes, how much words must read (4.5, or 7 for High contrast), and a plain ground. */
export interface ThemeDef {
	min?: number;
	plain?: boolean;
	light: ModeDef;
	dark: ModeDef;
}

/** What a colour follows while nobody has set it: the words beside it in the editor. */
export const FOLLOWS: Partial<Record<Colour, string>> = {
	lifted: 'Card',
	hover: 'Page and Text',
	sunken: 'Page',
	quiet: 'Text and Page',
	line: 'Card and Text',
	inset: 'Line',
	control: 'Card and Text',
	accentText: 'Accent',
	onAccent: 'Accent',
	focus: 'Accent',
	goodEdge: 'Done',
	dots: 'Text',
	dust: 'Text and Page',
	corners: 'Text and Page',
	q1: 'Accent',
	q2: 'Accent',
	q3: 'Accent',
	q4: 'Accent',
	q5: 'Accent',
	grid: 'Under the pointer',
	shadow: 'Text'
};

/** What each key moves: change a key and these follow it again, even ones the theme it started from set. */
export const DEPS: Record<Key, Colour[]> = {
	page: ['hover', 'sunken', 'quiet', 'control', 'accentText', 'warn', 'danger', 'goodEdge', 'dust', 'corners', 'grid'],
	card: ['lifted', 'hover', 'sunken', 'quiet', 'line', 'inset', 'control', 'accentText', 'warn', 'danger', 'goodEdge', 'grid'],
	text: ['lifted', 'hover', 'sunken', 'quiet', 'line', 'inset', 'control', 'dots', 'dust', 'corners', 'shadow', 'grid'],
	accent: ['accentText', 'onAccent', 'focus', 'q1', 'q2', 'q3', 'q4', 'q5']
};

/** The charts' eight series, each mode's own: a theme keeps them unless it sets them. */
const SERIES: Record<Mode, string[]> = {
	light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
	dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767']
};

export const HEX = /^#[0-9a-f]{6}$/;
export const hexRgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
export const rgbHex = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/** a toward b, by t from 0 to 1. */
export function mix(a: string, b: string, t: number): string {
	const x = hexRgb(a);
	const y = hexRgb(b);
	return rgbHex(x.map((v, i) => v + (y[i] - v) * t));
}
function lum(h: string): number {
	const c = hexRgb(h).map((v) => {
		v /= 255;
		return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
/** WCAG's contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
	const x = lum(a);
	const y = lum(b);
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/**
 * The nearest colour to c, toward black or white, whichever is the smaller change, that reaches `min` against every
 * ground; when none does, the one of black and white that reads best.
 */
export function readable(c: string, grounds: string[], min: number): string {
	const worst = (x: string) => Math.min(...grounds.map((g) => contrast(x, g)));
	if (worst(c) >= min) return c;
	let best: { t: number; x: string } | null = null;
	for (const to of ['#000000', '#ffffff']) {
		for (let t = 0.01; t <= 1; t = Math.round((t + 0.01) * 100) / 100) {
			const x = mix(c, to, t);
			if (worst(x) >= min) {
				if (!best || t < best.t) best = { t, x };
				break;
			}
		}
	}
	if (best) return best.x;
	return worst('#000000') >= worst('#ffffff') ? '#000000' : '#ffffff';
}

/** Hue, saturation and lightness, each 0 to 1. */
export function hsl(h: string): [number, number, number] {
	const c = hexRgb(h).map((v) => v / 255);
	const mx = Math.max(...c);
	const mn = Math.min(...c);
	const l = (mx + mn) / 2;
	const d = mx - mn;
	let hu = 0;
	let sa = 0;
	if (d) {
		sa = d / (1 - Math.abs(2 * l - 1));
		hu = mx === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
		hu /= 6;
	}
	return [hu, sa, l];
}
export function fromHsl(hu: number, sa: number, l: number): string {
	const c = (1 - Math.abs(2 * l - 1)) * sa;
	const x = c * (1 - Math.abs(((hu * 6) % 2) - 1));
	const m = l - c / 2;
	const r = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hu * 6) % 6];
	return rgbHex(r.map((v) => (v + m) * 255));
}

/**
 * The other mode's four keys, worked out from one mode's: the same hues, the lightness turned over. The ground keeps a
 * little of its colour; the accent keeps its own and is moved until it reads on the new ground. Past 4.5 (High
 * contrast) the ground is black or white.
 */
export function otherKeys(keys: Keys, to: Mode, min = 4.5): Keys {
	const p = hsl(keys.page);
	const a = hsl(keys.accent);
	const s = Math.min(p[1], 0.45);
	const hard = min > 4.5;
	if (to === 'dark') {
		const page = fromHsl(p[0], s, hard ? 0 : 0.06);
		const card = fromHsl(p[0], s * 0.9, hard ? 0 : 0.12);
		const text = fromHsl(p[0], Math.min(s, 0.25), hard ? 1 : 0.92);
		return { page, card, text, accent: readable(fromHsl(a[0], Math.min(a[1], 0.9), Math.max(a[2], 0.66)), [page, card], min) };
	}
	const page = fromHsl(p[0], Math.min(s, 0.3), hard ? 1 : 0.95);
	const card = fromHsl(p[0], Math.min(s, 0.5), hard ? 1 : 0.99);
	const text = fromHsl(p[0], Math.min(s, 0.35), hard ? 0 : 0.1);
	return { page, card, text, accent: readable(fromHsl(a[0], Math.min(a[1], 0.85), Math.min(a[2], 0.42)), [page, card], min) };
}

/** The grain's colour and strength over the page in each mode (tokens.css): the same in every theme. */
export const GRAIN: Record<Mode, { colour: string; alpha: number }> = { light: { colour: '#1c1917', alpha: 0.03 }, dark: { colour: '#faf7f2', alpha: 0.08 } };
/** The dots' strength over the page, and the corners' at the edge of the window, in each mode. */
export const DOTS: Record<Mode, number> = { light: 0.1, dark: 0.16 };
export const CORNERS: Record<Mode, number> = { light: 0.07, dark: 0.8 };

/**
 * The ground's worst pixel for words: a dot's middle over the grain at its strongest, and in light the vignette's
 * corner over that too (in dark it only darkens, away from the words). A plain ground is the page alone.
 */
export function worstGround(page: string, dots: string, corners: string, mode: Mode, plain = false): string {
	if (plain) return page;
	const dotted = mix(mix(page, dots, DOTS[mode]), GRAIN[mode].colour, GRAIN[mode].alpha);
	return mode === 'light' ? mix(dotted, corners, CORNERS.light) : dotted;
}

/** Every colour of one mode from its keys; what `set` holds wins. */
export function derive(keys: Keys, mode: Mode, set: Picked = {}, min = 4.5, plain = false): Colours {
	const L = mode === 'light';
	const k = { page: set.page ?? keys.page, card: set.card ?? keys.card, text: set.text ?? keys.text, accent: set.accent ?? keys.accent };
	const t = { ...k } as Colours;
	const put = (n: Colour, v: string) => (t[n] = set[n] ?? v);
	put('dots', k.text);
	put('corners', L ? mix(k.text, k.page, 0.2) : '#000000');
	// Words must read at the ground's worst pixel, not only on the plain page.
	const corner = worstGround(k.page, t.dots, t.corners, mode, plain);
	put('lifted', L ? k.card : mix(k.card, k.text, 0.07));
	put('hover', L ? mix(k.page, k.text, 0.065) : mix(k.card, k.text, 0.08));
	put('sunken', L ? mix(k.page, k.text, 0.065) : mix(k.page, k.card, 0.7));
	put('quiet', readable(mix(k.text, k.page, 0.3), [k.page, k.card, corner, t.sunken], min));
	put('line', mix(k.card, k.text, L ? 0.1 : 0.14));
	put('inset', L ? mix(k.card, k.text, 0.18) : t.line);
	put('control', readable(mix(k.card, k.text, L ? 0.6 : 0.54), [k.page, k.card], 3));
	put('accentText', readable(k.accent, [k.page, k.card, corner], min));
	put('onAccent', contrast('#ffffff', k.accent) >= contrast('#0c0a09', k.accent) ? '#ffffff' : '#0c0a09');
	put('focus', k.accent);
	put('good', '#0ca30c');
	put('goodEdge', L ? readable('#0ca30c', [k.page, k.card], 3) : t.good);
	put('onGood', '#0c0a09');
	put('warn', readable(L ? '#b45309' : '#fbbf24', [k.page, k.card, corner], min));
	put('danger', readable(L ? '#c81e1e' : '#fb8a8a', [k.page, k.card, corner], min));
	put('dust', L ? mix(k.text, k.page, 0.27) : mix(k.text, k.page, 0.02));
	SERIES[mode].forEach((c, i) => put(`s${i + 1}` as Colour, c));
	const scale = L
		? [mix(k.accent, '#ffffff', 0.78), mix(k.accent, '#ffffff', 0.55), mix(k.accent, '#ffffff', 0.25), mix(k.accent, '#000000', 0.15), mix(k.accent, '#000000', 0.45)]
		: [mix(k.accent, '#000000', 0.6), mix(k.accent, '#000000', 0.45), mix(k.accent, '#000000', 0.2), k.accent, mix(k.accent, '#ffffff', 0.45)];
	scale.forEach((c, i) => put(`q${i + 1}` as Colour, c));
	put('grid', t.hover);
	put('shadow', L ? k.text : '#000000');
	put('scrim', '#000000');
	return t;
}

/** A theme's colours in one mode. */
export const coloursOf = (def: ThemeDef, mode: Mode): Colours => derive(def[mode].keys, mode, def[mode].set, def.min, def.plain);

export interface Check {
	fg: Colour;
	bg: Colour;
	/** The colour it was read on: for the page, the ground's worst pixel. */
	on: string;
	ratio: number;
	min: number;
}
/** The pairs the editor checks, each with what it must reach: words 4.5 (7 for High contrast), a control's edge 3. */
const PAIRS: [Colour, Colour, 'words' | 'edge'][] = [
	['text', 'page', 'words'],
	['text', 'card', 'words'],
	['quiet', 'page', 'words'],
	['quiet', 'card', 'words'],
	['accentText', 'page', 'words'],
	['accentText', 'card', 'words'],
	['onAccent', 'accent', 'words'],
	['warn', 'card', 'words'],
	['danger', 'card', 'words'],
	['onGood', 'good', 'words'],
	['control', 'card', 'edge']
];
export function checks(t: Colours, mode: Mode, min = 4.5, plain = false): Check[] {
	const ground = worstGround(t.page, t.dots, t.corners, mode, plain);
	return PAIRS.map(([fg, bg, kind]) => {
		const on = bg === 'page' ? ground : t[bg];
		return { fg, bg, on, ratio: Math.floor(contrast(t[fg], on) * 100) / 100, min: kind === 'edge' ? 3 : min };
	});
}
/** A theme's checks in one mode. */
export const checksOf = (def: ThemeDef, mode: Mode): Check[] => checks(coloursOf(def, mode), mode, def.min, def.plain);

/** "rgba(28, 25, 23, 0.1)", as tokens.css writes them. */
export function rgba(hex: string, a: number): string {
	const [r, g, b] = hexRgb(hex);
	return `rgba(${r}, ${g}, ${b}, ${a})`;
}
