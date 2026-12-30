// The parts of a log's time: a Choice that picks several (`several`) keeps each option it picked with the time spent on
// it, such as Anki 10½ and Vocabulary 14½ of a study session's 25 minutes. They sit in the log's summary entry under
// SPLIT, by Choice field id and then option id, in the unit of the log's time field. The Choice itself keeps one value,
// the part with the most time, so everything that reads one option still reads it. The time not given to a part is
// "not split": the time field's total less the parts.

/** The summary entry's key for each part's time. */
export const SPLIT = '_split';

/** Each part's time, by option id. */
export type Parts = Record<string, number>;
/** By Choice field id. */
export type Split = Record<string, Parts>;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The parts a log's summary values hold, by Choice field id; anything else under SPLIT is left out. */
export function splitOf(values: Record<string, unknown> | null | undefined): Split {
	const raw = values?.[SPLIT];
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
	const out: Split = {};
	for (const [field, parts] of Object.entries(raw as Record<string, unknown>)) {
		if (!parts || typeof parts !== 'object' || Array.isArray(parts)) continue;
		const p = Object.fromEntries(Object.entries(parts as Record<string, unknown>).filter(([, v]) => isNum(v) && v >= 0)) as Parts;
		out[field] = p;
	}
	return out;
}

/** The parts of one Choice field: those it holds, and the one value it keeps if that isn't among them (with no time). */
export function partsOf(values: Record<string, unknown> | null | undefined, fieldId: string): Parts {
	const p = { ...(splitOf(values)[fieldId] ?? {}) };
	const one = values?.[fieldId];
	if (typeof one === 'string' && one && !(one in p)) p[one] = 0;
	return p;
}

/**
 * A Choice's parts in words, each with its time: "Anki 20 · Listening 15". Null when the log holds fewer than two: its
 * one option says it all then. In the order of the field's options, with a name for each from `name`.
 */
export function partsSaid(values: Record<string, unknown> | null | undefined, fieldId: string, name: (id: string) => string | null, order: readonly string[] = []): string | null {
	const p = partsOf(values, fieldId);
	const ids = Object.keys(p);
	if (ids.length < 2) return null;
	const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
	return [...ids]
		.sort((a, b) => rank(a) - rank(b))
		.map((id) => ({ said: name(id), n: p[id] }))
		.filter((x) => x.said)
		.map((x) => (x.n > 0 ? `${x.said} ${Number.isInteger(x.n * 2) ? halves(x.n) : Math.round(x.n * 100) / 100}` : x.said))
		.join(' · ');
}

/** The sum of the parts' time. */
export const partsTotal = (p: Parts) => round3(Object.values(p).reduce((a, b) => a + b, 0));

/**
 * The option a Choice that picks several keeps as its one value: the part with the most time. A tie keeps `now` when it
 * is one of them, else the first in `order` (the field's options). Null with no parts.
 */
export function mostTime(p: Parts, now: unknown, order: readonly string[]): string | null {
	const ids = Object.keys(p);
	if (!ids.length) return null;
	const most = Math.max(...ids.map((id) => p[id]));
	const top = ids.filter((id) => p[id] === most);
	if (typeof now === 'string' && top.includes(now)) return now;
	const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
	return [...top].sort((a, b) => rank(a) - rank(b))[0];
}

/**
 * Time added to parts (or taken off, with a negative number, for an Undo). A part never goes below nothing, and one an
 * Undo takes down to nothing leaves the log; a part picked with no time that nothing is taken from stays.
 */
export function addParts(p: Parts, add: Parts): Parts {
	const out = { ...p };
	for (const [id, n] of Object.entries(add)) {
		if (!isNum(n) || n === 0) continue;
		const v = round3((out[id] ?? 0) + n);
		if (n < 0 && v <= 0) delete out[id];
		else out[id] = Math.max(0, v);
	}
	return out;
}

/**
 * The summary values with each part's time added (addParts) to a Choice field that picks several, and its one value the
 * part with the most time. With no parts left it keeps no value, unless it held one the parts never touched.
 */
export function withParts(values: Record<string, unknown>, fieldId: string, add: Parts, order: readonly string[]): Record<string, unknown> {
	const before = partsOf(values, fieldId);
	const p = addParts(before, add);
	const split = { ...splitOf(values), [fieldId]: p };
	const one = mostTime(p, values[fieldId], order);
	const out: Record<string, unknown> = { ...values, [SPLIT]: split };
	if (one) out[fieldId] = one;
	else delete out[fieldId];
	return out;
}

/**
 * The summary values with these parts as a Choice's, in place of its own: its one value is the part with the most time,
 * and the time field (`timeId`) holds at least them all, what it holds beyond them being not split.
 */
export function putParts(values: Record<string, unknown>, fieldId: string, p: Parts, order: readonly string[], timeId: string | null): Record<string, unknown> {
	const { [fieldId]: was, ...rest } = values;
	const one = mostTime(p, was, order);
	const sum = partsTotal(p);
	const time = timeId && sum > 0 && !(isNum(values[timeId]) && values[timeId] >= sum) ? { [timeId]: sum } : {};
	return { ...rest, ...(one ? { [fieldId]: one } : {}), ...time, [SPLIT]: { ...splitOf(values), [fieldId]: p } };
}

/**
 * A log's parts brought down to what its time field holds (`total`), for minutes taken off it: an Undo of a round, whose
 * minutes may have been given to another part since. The part with the most time gives first; one left with none leaves.
 */
export function fitParts(p: Parts, total: number): Parts {
	const out = { ...p };
	for (let over = round3(partsTotal(out) - Math.max(0, total)); over > 0; ) {
		const [id, n] = Object.entries(out).sort((a, b) => b[1] - a[1])[0];
		const off = Math.min(n, over);
		if (round3(n - off) > 0) out[id] = round3(n - off);
		else delete out[id];
		over = round3(over - off);
	}
	return out;
}
/** The summary values with the parts of each Choice in them fitted (fitParts), and its one value the part with the most time. */
export function fitSplit(values: Record<string, unknown>, total: number): Record<string, unknown> {
	const split = splitOf(values);
	const over = Object.keys(split).filter((f) => partsTotal(split[f]) > Math.max(0, total));
	if (!over.length) return values;
	const out: Record<string, unknown> = { ...values };
	for (const f of over) {
		split[f] = fitParts(split[f], total);
		const one = mostTime(split[f], values[f], []);
		if (one) out[f] = one;
		else delete out[f];
	}
	return { ...out, [SPLIT]: split };
}

/**
 * A round's minutes shared out by the seconds each part had, in halves of a minute that add up to `minutes`: the largest
 * remainders get the halves left over. `_` is the time no part had (not split). Parts with no share are left out.
 */
export function shares(seconds: Record<string, number>, minutes: number): Record<string, number> {
	const ids = Object.keys(seconds).filter((id) => seconds[id] > 0);
	const total = ids.reduce((a, id) => a + seconds[id], 0);
	if (!total || !minutes) return {};
	const halves = Math.round(Math.abs(minutes) * 2);
	const exact = ids.map((id) => ({ id, h: (seconds[id] / total) * halves }));
	const out = exact.map((e) => ({ id: e.id, h: Math.floor(e.h), r: e.h - Math.floor(e.h) }));
	let left = halves - out.reduce((a, e) => a + e.h, 0);
	for (const e of [...out].sort((a, b) => b.r - a.r)) {
		if (left <= 0) break;
		e.h++;
		left--;
	}
	const sign = minutes < 0 ? -1 : 1;
	return Object.fromEntries(out.filter((e) => e.h > 0).map((e) => [e.id, (sign * e.h) / 2]));
}

/** "10½", "½", "14": minutes as halves read. */
export function halves(n: number): string {
	const whole = Math.floor(Math.abs(n) + 1e-9);
	const half = Math.abs(n) - whole >= 0.25 && Math.abs(n) - whole < 0.75;
	const up = Math.abs(n) - whole >= 0.75 ? 1 : 0;
	const body = half ? `${whole || ''}½` : String(whole + up);
	return `${n < 0 ? '−' : ''}${body}`;
}

/** The parts converted with the time they are of (its unit changed): `total` is that time in the new unit, never less than they add up to. */
export function convertParts(split: Split, factor: number, total: number): Split {
	return Object.fromEntries(
		Object.entries(split).map(([field, parts]) => {
			const p: Parts = Object.fromEntries(Object.entries(parts).map(([id, n]) => [id, round3(n * factor)]));
			// Rounded up together they can pass it by a thousandth or two: the largest gives that up.
			const over = round3(partsTotal(p) - Math.max(total, 0));
			const most = Object.keys(p).sort((a, b) => p[b] - p[a])[0];
			if (most && over > 0 && over <= 0.001 * Object.keys(p).length) p[most] = round3(p[most] - over);
			return [field, p];
		})
	);
}
