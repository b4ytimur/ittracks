// How stats numbers read: 1,284 · 12.9K · 2 h 5 min · 75% · €198.
import { dayFormat, numberFormat } from '#lib/day-format.ts';
import type { ValueKind } from './engine';

/** A number with at most so many decimals. */
const upTo = ([0, 1, 2] as const).map((max) => numberFormat({ maximumFractionDigits: max }));
const digits = (v: number) => (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);

/** A plain number with sensible decimals. */
export function num(v: number): string {
	return upTo[digits(v)](v);
}

/** Short form for axes: 950, 1,284, 12.9K, 4.2M. */
export function compact(v: number): string {
	const a = Math.abs(v);
	if (a >= 1e6) return `${upTo[1](v / 1e6)}M`;
	if (a >= 1e4) return `${upTo[1](v / 1e3)}K`;
	return num(v);
}

/** Minutes as "45 min" or "2 h 5 min"; short times keep their seconds: "45 s", "1 min 30 s". */
export function duration(min: number): string {
	const neg = min < 0;
	const secs = Math.round(Math.abs(min) * 60);
	let out: string;
	// Less than half a second: not "0 min", which reads as nothing at all.
	if (secs === 0 && min !== 0) out = 'under 1 s';
	else if (secs < 600 && secs % 60 !== 0) out = secs < 60 ? `${secs} s` : `${Math.floor(secs / 60)} min ${secs % 60} s`;
	else {
		const m = Math.round(Math.abs(min));
		const h = Math.floor(m / 60);
		out = h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
	}
	return neg ? `−${out}` : out;
}

const isSymbol = (u: string) => /^[^\p{L}\p{N}\s]{1,3}$/u.test(u);
/** Signs written right after the number, as in 94% or 20°; any other sign (a currency's) goes in front. */
const TRAILING = new Set(['%', '‰', '°']);

/**
 * A unit as it reads after `n`: one of a plural word drops its ending ("1 word", "1 glass", "1 rep"); anything else
 * stays as typed ("2 words", "1 min", "1 kg").
 */
export function unitFor(n: number, unit: string): string {
	if (Math.abs(n) !== 1 || unit.length < 3 || !/[a-z]s$/i.test(unit) || /ss$/i.test(unit)) return unit;
	return /(ss|x|ch|sh)es$/i.test(unit) ? unit.slice(0, -2) : unit.slice(0, -1);
}

const cents = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** An amount of money or of a jar's unit: "$0.60", "$129", "3.50 EUR", "14 stars". A sign such as $ goes in front. */
export function money(v: number, unit: string): string {
	const n = (Number.isInteger(v) ? upTo[0] : cents)(Math.abs(v));
	const sign = v < 0 ? '−' : '';
	if (!unit) return sign + n;
	return isSymbol(unit) && !TRAILING.has(unit) ? `${sign}${unit}${n}` : `${sign}${n} ${unit}`;
}

/** A value with its unit, the way a card shows it. */
export function value(v: number | null | undefined, unit: string, kind: ValueKind, opts: { short?: boolean } = {}): string {
	if (v === null || v === undefined || !Number.isFinite(v)) return '–';
	if (kind === 'percent') return `${upTo[Math.abs(v) < 10 ? 1 : 0](v)}%`;
	if (kind === 'duration' && (unit === 'min' || unit === '')) return duration(v);
	const n = opts.short ? compact(v) : num(v);
	if (!unit) return n;
	if (v === 1 && ['times', 'sets', 'slips', 'days', 'logs'].includes(unit)) unit = unit.slice(0, -1);
	if (TRAILING.has(unit)) return `${n}${unit}`;
	if (isSymbol(unit)) return opts.short ? (v < 0 ? `−${unit}${n.replace('-', '')}` : `${unit}${n}`) : money(v, unit);
	return `${n} ${unit}`;
}

/** The same value as its number and its unit, for a figure with the unit small beside it. A sign, a % and a length of time
 *  are part of the number. */
export function valueParts(v: number | null | undefined, unit: string, kind: ValueKind): [number: string, unit: string] {
	const all = value(v, unit, kind);
	const n = v === null || v === undefined ? all : num(v);
	return all.startsWith(`${n} `) ? [n, all.slice(n.length + 1)] : [all, ''];
}

/** Axis tick text: no unit except %, and durations in hours once they're long. */
export function tick(v: number, unit: string, kind: ValueKind, max: number): string {
	if (kind === 'percent') return `${compact(v)}%`;
	if (kind === 'duration' && max >= 180) return `${compact(v / 60)} h`;
	return compact(v);
}

/** The name of the period a card compares with. */
export function previousName(range: string): string {
	if (range === 'week') return 'last week';
	if (range === 'month') return 'last month';
	if (range === 'year') return 'last year';
	if (range === '7d') return 'the 7 days before';
	if (range === '30d') return 'the 30 days before';
	if (range === '90d') return 'the 90 days before';
	if (range === '12m') return 'the 12 months before';
	return 'the period before';
}

/** "+3 vs last week", and whether that is good news. */
export function delta(cur: number | null, prev: number | null, unit: string, kind: ValueKind, upIsGood: boolean, range: string): { text: string; good: boolean | null } | null {
	if (cur === null || prev === null) return null;
	const d = cur - prev;
	const name = previousName(range);
	if (Math.abs(d) < 1e-9) return { text: `Same as ${name}`, good: null };
	const sign = d > 0 ? '+' : '−';
	const body = kind === 'percent' ? `${upTo[1](Math.abs(d))} pts` : value(Math.abs(d), unit, kind);
	return { text: `${sign}${body} vs ${name}`, good: d > 0 === upIsGood };
}

/** Round numbers for an axis: 0, 50, 100, 150. */
export function niceTicks(min: number, max: number, count = 4): number[] {
	if (min === max) {
		if (max === 0) return [0, 1];
		min = Math.min(0, min);
		max = max > 0 ? max : 0;
	}
	const span = max - min;
	const raw = span / count;
	const mag = 10 ** Math.floor(Math.log10(raw));
	const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? 10 * mag;
	const lo = Math.floor(min / step) * step;
	const hi = Math.ceil(max / step) * step;
	const out: number[] = [];
	for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v / step) * step);
	return out;
}

/** A series' colour in a chart of `of` of them. One alone is told apart from nothing, so it takes the theme's accent, as a sparkline does. */
export const seriesColor = (i: number, key: string, of = 2) => (key === 'other' ? 'var(--ink-muted)' : of === 1 ? 'var(--accent)' : `var(--series-${(i % 8) + 1})`);

/** One of five steps of the amount ramp, 0 for nothing. */
export function step(v: number | null, max: number): number {
	if (v === null || v <= 0 || max <= 0) return 0;
	return Math.min(5, Math.max(1, Math.ceil((v / max) * 5)));
}

export const longDate = dayFormat({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const shortDay = dayFormat({ day: 'numeric', month: 'short' });
