// Two changes made from the same start, put together (a three-way merge), for settings saved whole: a list of themes, say.
// Objects merge by key and lists of things with an `id` by that id, so changes to different parts both stay. Where both
// changed the same part, `theirs` stays and it counts as a clash. Pure and for plain JSON.

type Json = unknown;
const isObject = (v: Json): v is Record<string, Json> => typeof v === 'object' && v !== null && !Array.isArray(v);
type Item = Record<string, Json> & { id: string };
const isList = (v: Json): v is Item[] => Array.isArray(v) && v.every((x) => isObject(x) && typeof x.id === 'string');
/** The same JSON, whatever the order of its keys; missing and null alike. */
export const same = (a: Json, b: Json): boolean => {
	if (a === b || (a ?? null) === (b ?? null)) return true;
	if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
	return isObject(a) && isObject(b) && [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k]));
};

export interface Merged {
	/** Undefined: neither has it any more. */
	value: Json;
	/** Both changed the same part, differently. */
	clash: boolean;
}

/** `mine` and `theirs`, both changed from `base`, as one. */
export function merge(base: Json, mine: Json, theirs: Json): Merged {
	if (same(mine, base) || same(mine, theirs)) return { value: theirs, clash: false };
	if (same(theirs, base)) return { value: mine, clash: false };
	// One side dropping it whole drops the keys it had; what the other put in it stays.
	const [m0, t0] = [mine ?? {}, theirs ?? {}];
	if (isObject(base) && isObject(m0) && isObject(t0)) {
		let clash = false;
		const value: Record<string, Json> = {};
		for (const k of new Set([...Object.keys(t0), ...Object.keys(m0)])) {
			const m = merge(base[k], m0[k], t0[k]);
			clash ||= m.clash;
			if (m.value !== undefined) value[k] = m.value;
		}
		return { value: Object.keys(value).length || (mine && theirs) ? value : undefined, clash };
	}
	if (isList(mine) && isList(theirs) && isList(base)) {
		let clash = false;
		const by = (xs: Item[]) => new Map(xs.map((x) => [x.id, x]));
		const [b, m, t] = [by(base), by(mine), by(theirs)];
		const one = (id: string) => {
			// A thing taken out on one side and changed on the other is one or the other, never a part of it.
			const [x, y, z] = [b.get(id), m.get(id), t.get(id)];
			const r = x && !y !== !z && !same(x, y ?? z) ? { value: z, clash: true } : merge(x, y, z);
			clash ||= r.clash;
			return r.value as Item | undefined;
		};
		const value = theirs.flatMap((x) => one(x.id) ?? []);
		// One only `mine` has goes back after the one it followed there.
		mine.forEach((x, i) => {
			if (t.has(x.id)) return;
			const back = one(x.id);
			if (!back) return;
			const after = mine.slice(0, i).findLast((y) => value.some((v) => v.id === y.id));
			value.splice(after ? value.findIndex((v) => v.id === after.id) + 1 : 0, 0, back);
		});
		return { value, clash };
	}
	return { value: theirs, clash: true };
}
