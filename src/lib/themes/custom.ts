// Themes of your own: each starts as a copy of another and keeps that copy (`base`), so any colour can go back to it.
// Colours the person sets are `set`; colours the copy had set itself are `inh`, and a key's change lets the colours that
// follow it follow again (DEPS), so a new accent moves the links and the scale even where the first theme had set them.
import { checksOf, COLOURS, coloursOf, DEPS, groundOf, HEX, KEYS, MODES, PATTERNS, ROUNDS, SHADOW_DEPTHS, isKey, otherKeys, readable, suggest, type Colour, type Ground, type Harmony, type Key, type Keys, type Mode, type Picked, type Scheme, type ThemeDef } from './model.ts';
import { PRESETS, STONE, presetOf } from './presets.ts';

export interface CustomMode {
	keys: Keys;
	/** What the person set. */
	set: Picked;
	/** What the theme it started from had set, while it still holds. */
	inh: Picked;
	/** Which of the four the person locked (true) or opened (false) for Suggest the rest, over what isKept says. */
	lock?: Partial<Record<Key, boolean>>;
	/** Which of the four Suggest the rest picked, until the person picks them. */
	sug?: Partial<Record<Key, true>>;
}
export interface CustomTheme {
	id: string;
	name: string;
	/** The preset it comes from in the end, which it falls back to when deleted while in use. */
	fromId: string;
	/** The theme it was copied from, by name: Back to Tide’s. */
	fromName: string;
	min?: number;
	plain?: boolean;
	/** Its ground: the pattern, grain, corners, dust, shadows and rounding. Missing in one stored before there was any,
	 * which has the ground of the theme it came from. */
	ground?: Ground;
	/** That theme's colours when it was copied. */
	base: Record<Mode, { keys: Keys; set: Picked }>;
	light: CustomMode;
	dark: CustomMode;
}
/**
 * Whether a stored theme of yours has the shape every part reads: one restored from an export written by hand or by an
 * older version is left out rather than stopping every page from painting.
 */
export function wellFormed(x: unknown): x is CustomTheme {
	const o = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
	const keys = (v: unknown) => o(v) && KEYS.every((k) => typeof v[k] === 'string' && HEX.test(v[k]));
	const picked = (v: unknown) => o(v) && Object.entries(v).every(([k, h]) => (COLOURS as string[]).includes(k) && typeof h === 'string' && HEX.test(h));
	if (!o(x) || typeof x.id !== 'string' || !MINE.test(x.id) || typeof x.name !== 'string' || typeof x.fromId !== 'string' || typeof x.fromName !== 'string') return false;
	if (x.min !== undefined && typeof x.min !== 'number') return false;
	if (x.ground !== undefined && !groundShaped(x.ground)) return false;
	if (!o(x.base)) return false;
	const base = x.base;
	const flags = (v: unknown, only?: true) => v === undefined || (o(v) && Object.entries(v).every(([k, f]) => isKey(k) && (only ? f === true : typeof f === 'boolean')));
	return MODES.every((m) => {
		const b = base[m];
		const c = x[m];
		return o(b) && keys(b.keys) && picked(b.set) && o(c) && keys(c.keys) && picked(c.set) && picked(c.inh) && flags(c.lock) && flags(c.sug, true);
	});
}
/** Whether a stored ground has every part, each one there can be. */
function groundShaped(g: unknown): g is Ground {
	if (typeof g !== 'object' || g === null || Array.isArray(g)) return false;
	const x = g as Record<string, unknown>;
	const one = (v: unknown, of: readonly string[]) => typeof v === 'string' && of.includes(v);
	return Object.keys(x).length === 6 && one(x.pattern, PATTERNS) && typeof x.grain === 'boolean' && typeof x.corners === 'boolean' && typeof x.dust === 'boolean' && one(x.shadows, SHADOW_DEPTHS) && one(x.round, ROUNDS);
}

/** A theme of either kind, as the Theme line and the editor show it. */
export type AnyTheme = (typeof PRESETS)[number] | CustomTheme;

/** How many themes of your own an account keeps. */
export const MAX_THEMES = 30;
export const NAME_MAX = 40;
/** A theme of your own is named "mine-" and eight letters or digits, so it never takes a preset's id. */
export const MINE = /^mine-[a-z0-9]{8}$/;

export const isCustom = (t: AnyTheme): t is CustomTheme => 'base' in t;
export const shownName = (t: { name: string }) => t.name.trim() || 'Untitled';
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** A custom mode's colours as painted: what it inherited, under what was set. */
export const merged = (m: CustomMode): Picked => ({ ...m.inh, ...m.set });

/** What a theme paints. */
export function defOf(t: AnyTheme): ThemeDef {
	if (!isCustom(t)) return t;
	return { min: t.min, plain: t.plain, ground: t.ground, light: { keys: t.light.keys, set: merged(t.light) }, dark: { keys: t.dark.keys, set: merged(t.dark) } };
}

/** The theme an id names: a preset, one of yours, or Stone when it is neither (deleted on another device). */
export const themeById = (id: string | null | undefined, mine: CustomTheme[] = []): AnyTheme => presetOf(id) ?? mine.find((c) => c.id === id) ?? presetOf(STONE)!;

/** What a page is painted with, read from the account's settings. */
export interface Look {
	id: string;
	scheme: Scheme;
	def: ThemeDef;
}
export function lookOf(s: { theme?: string | null; scheme?: Scheme | null; themes?: CustomTheme[] | null }): Look {
	const t = themeById(s.theme, s.themes ?? []);
	return { id: t.id, scheme: s.scheme ?? 'device', def: defOf(t) };
}

/** A name no theme of yours has yet: "My theme", then "My theme 2". */
export function unique(mine: CustomTheme[], name: string): string {
	const taken = new Set(mine.map((c) => c.name));
	let x = name.slice(0, NAME_MAX);
	for (let n = 2; taken.has(x); n++) x = `${name.slice(0, NAME_MAX - String(n).length - 1)} ${n}`;
	return x;
}

const newId = () => {
	const b = new Uint8Array(8);
	crypto.getRandomValues(b);
	return 'mine-' + [...b].map((x) => '0123456789abcdefghijklmnopqrstuvwxyz'[x % 36]).join('');
};

/** A new theme of yours, copied from t: its colours now, and a copy of them kept to go back to. */
export function copyOf(t: AnyTheme, name: string): CustomTheme {
	const def = defOf(t);
	const mode = (m: Mode): CustomMode => ({ keys: clone(def[m].keys), set: {}, inh: clone(def[m].set ?? {}) });
	return {
		id: newId(),
		name,
		fromId: isCustom(t) ? t.fromId : t.id,
		fromName: shownName(t),
		...(def.min ? { min: def.min } : {}),
		...(def.plain ? { plain: true } : {}),
		ground: groundOf(def),
		base: { light: { keys: clone(def.light.keys), set: clone(def.light.set ?? {}) }, dark: { keys: clone(def.dark.keys), set: clone(def.dark.set ?? {}) } },
		light: mode('light'),
		dark: mode('dark')
	};
}

/** Whether the person changed this colour from the theme it started from. */
export const isMine = (t: CustomTheme, mode: Mode, c: Colour) => (isKey(c) ? t[mode].keys[c] !== t.base[mode].keys[c] : t[mode].set[c] !== undefined);
/** Whether the theme it started from had this colour of its own, so going back is to that colour, not to what follows. */
export const inBase = (t: CustomTheme, mode: Mode, c: Colour) => isKey(c) || t.base[mode].set[c] !== undefined;

/** The theme with one colour changed. A key's change lets what follows it follow again. */
export function withColour(t: CustomTheme, mode: Mode, c: Colour, hex: string): CustomTheme {
	const x = clone(t);
	const m = x[mode];
	if (isKey(c)) {
		m.keys[c] = hex;
		for (const d of DEPS[c]) delete m.inh[d];
		// Picked by hand: the person's, so kept as theirs are.
		if (m.sug) delete m.sug[c];
		if (m.lock) delete m.lock[c];
	} else m.set[c] = hex;
	return x;
}

/** The theme with one colour back as the theme it started from had it. A key's colours that follow come back with it
 * once all four keys are back. */
export function withBack(t: CustomTheme, mode: Mode, c: Colour): CustomTheme {
	const x = clone(t);
	const m = x[mode];
	const b = x.base[mode];
	if (isKey(c)) {
		m.keys[c] = b.keys[c];
		if (m.sug) delete m.sug[c];
		if (m.lock) delete m.lock[c];
		if (KEYS.every((k) => m.keys[k] === b.keys[k])) for (const d of DEPS[c]) if (b.set[d] !== undefined && m.set[d] === undefined) m.inh[d] = b.set[d];
	} else {
		delete m.set[c];
		if (b.set[c] !== undefined) m.inh[c] = b.set[c];
	}
	return x;
}

/** The theme with one mode worked out from the other's four keys; Done and the words on it stay. */
export function withWorkedOut(t: CustomTheme, from: Mode): CustomTheme {
	const to: Mode = from === 'light' ? 'dark' : 'light';
	const x = clone(t);
	const keep: Colour[] = ['good', 'onGood'];
	const next: CustomMode = { keys: otherKeys(t[from].keys, to, t.min), set: {}, inh: {} };
	for (const k of keep) {
		if (t[to].set[k]) next.set[k] = t[to].set[k];
		if (t[to].inh[k]) next.inh[k] = t[to].inh[k];
	}
	x[to] = next;
	return x;
}

/**
 * The nearest colour to c as it is that reads on everything it is checked on, or null when none does. Worked out again
 * until it holds: the ground's worst pixel moves with the colour when the dots and corners follow it (Text).
 */
export function readableColour(t: CustomTheme, mode: Mode, c: Colour): string | null {
	let x = t;
	for (let i = 0; i < 8; i++) {
		const def = defOf(x);
		const on = checksOf(def, mode).filter((k) => k.fg === c);
		const now = coloursOf(def, mode)[c];
		if (on.every((k) => k.ratio >= k.min)) return now;
		const next = readable(now, on.map((k) => k.on), on[0].min);
		if (next === now) return null;
		x = withColour(x, mode, c, next);
	}
	return null;
}

/** The theme with one part of its ground changed. */
export function withGround<K extends keyof Ground>(t: CustomTheme, part: K, value: Ground[K]): CustomTheme {
	const x = clone(t);
	x.ground = { ...groundOf(x), [part]: value };
	return x;
}

/**
 * Whether Suggest the rest keeps this one of the four: as its lock says, once the person has locked or opened it;
 * until then, a colour the person picked is kept, and one the first theme had, or one suggested, isn't.
 */
export function isKept(t: CustomTheme, mode: Mode, k: Key): boolean {
	const m = t[mode];
	return m.lock?.[k] ?? (isMine(t, mode, k) && !m.sug?.[k]);
}
export const keptOf = (t: CustomTheme, mode: Mode) => Object.fromEntries(KEYS.map((k) => [k, isKept(t, mode, k)])) as Record<Key, boolean>;
/** The theme with one of the four locked or opened for Suggest the rest. */
export function withLock(t: CustomTheme, mode: Mode, k: Key, kept: boolean): CustomTheme {
	const x = clone(t);
	x[mode].lock = { ...x[mode].lock, [k]: kept };
	return x;
}
/**
 * The theme with the four that aren't kept suggested, the n-th way round (model.ts' suggest), and what was suggested
 * and kept. As with a key picked by hand, what follows a suggested one follows it again.
 */
export function withSuggestion(t: CustomTheme, mode: Mode, n: number): { theme: CustomTheme; harmony: Harmony; open: Key[]; kept: Key[] } {
	const keep = keptOf(t, mode);
	const open = KEYS.filter((k) => !keep[k]);
	const kept = KEYS.filter((k) => keep[k]);
	const out = suggest(t[mode].keys, keep, mode, n, t.min);
	const x = clone(t);
	const m = x[mode];
	for (const k of open) {
		m.keys[k] = out.keys[k];
		for (const d of DEPS[k]) delete m.inh[d];
		m.sug = { ...m.sug, [k]: true };
	}
	return { theme: x, harmony: out.harmony, open, kept };
}

/** The other mode. */
export const otherMode = (m: Mode): Mode => (m === 'light' ? 'dark' : 'light');
export { MODES };
