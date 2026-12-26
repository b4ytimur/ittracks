// A number as people type it: "62,5" and "62.5" are the same, and "10,000" is ten thousand, not ten. Pure, but for the
// device's own way with decimals, which decides what a comma before three digits means.

/** Whether this device writes one and a half as "1,5". */
const commaDecimals = (): boolean => new Intl.NumberFormat().format(1.5).includes(',');

/** Thousands with commas, as in "10,000" or "1,234,567.5"; and with points, only where there are two or more of them. */
const COMMAS = /^([-+]?[1-9]\d{0,2})((?:,\d{3})+)(\.\d*)?$/;
const POINTS = /^([-+]?[1-9]\d{0,2})((?:\.\d{3}){2,})(,\d*)?$/;

/**
 * The number typed, or NaN when it isn't one. `comma`: a single comma is a decimal one also before three digits
 * ("62,125"), as on a device that writes them so. A point always is one, since that is how the app shows its numbers.
 */
export function readNumber(text: string, comma: boolean = commaDecimals()): number {
	const t = text.trim().replace(/^[−–]/, '-');
	if (!t) return NaN;
	const m = COMMAS.exec(t);
	if (m && !(comma && !m[3] && m[2].length === 4)) return Number(m[1] + m[2].replaceAll(',', '') + (m[3] ?? ''));
	const p = POINTS.exec(t);
	if (p) return Number(p[1] + p[2].replaceAll('.', '') + (p[3] ?? '').replace(',', '.'));
	return Number(t.replace(',', '.'));
}
