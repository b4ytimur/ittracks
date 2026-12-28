// One JSON value as many cells, so two devices that change different settings both keep their change.
//
// The manifest's rules cut it. A cell is named by its path (`["views","saved","v1"]`) and holds `[value]`,
// `[]` where there is none, or null where it is what the app starts with. A save that writes out what was
// only assumed before is then no change, and can't undo one made elsewhere.
import { canon, same } from './canon';
import type { SettingRule } from './manifest';
import type { Cells } from './types';

type Obj = Record<string, unknown>;
export interface Doc {
	/** The column with the value, as JSON. */
	col: string;
	rules: Record<string, SettingRule>;
	/** The value as the app reads it, with everything it assumes filled in. */
	read: (raw: Obj) => Obj;
}

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (o: unknown, k: string): unknown => (isObject(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const name = (path: string[]) => JSON.stringify(path);
const idOf = (x: unknown, key: string) => {
	const id = own(x, key);
	return typeof id === 'string' ? id : null;
};

/** An object with a cell per key that has any: its own cell says only whether it is there while it is empty. */
const SOME = Symbol();
/** Every cell that has a value. A list has one of its own too, the order of its ids. */
function walk(value: unknown, rule: SettingRule, path: string[], out: Map<string, unknown>): Map<string, unknown> {
	if (value === undefined) return out;
	if (rule === 'whole') out.set(name(path), value);
	else if (rule === 'keys') {
		if (!isObject(value)) return out;
		const there = Object.entries(value).filter(([, v]) => v !== undefined);
		for (const [k, v] of there) out.set(name([...path, k]), v);
		out.set(name(path), there.length ? SOME : {});
	} else if ('parts' in rule) {
		for (const [k, r] of Object.entries(rule.parts)) walk(own(value, k), r, [...path, k], out);
	} else if ('items' in rule && Array.isArray(value)) {
		const ids = new Map<string, unknown>();
		for (const x of value) {
			const id = idOf(x, rule.items);
			if (id !== null && !ids.has(id)) ids.set(id, x);
		}
		for (const [id, x] of ids) out.set(name([...path, id]), x);
		out.set(name(path), [...ids.keys()]);
	}
	return out;
}
const all = (d: Doc, raw: Obj) => walk(d.read(raw), { parts: d.rules }, [], new Map());

/** The value as cells: only those that differ from what the app starts with. */
export function cut(d: Doc, raw: Obj): Cells {
	const [there, start] = [all(d, raw), all(d, {})];
	const out: Cells = {};
	for (const [c, v] of there) if (v !== SOME && (start.get(c) === SOME || !start.has(c) || !same(v, start.get(c)))) out[c] = [v];
	for (const c of start.keys()) if (!there.has(c)) out[c] = [];
	return out;
}

/**
 * The value with these registers in it. What has no rule here, or stays on this device, is left as it is;
 * a cell from a newer version of the app has no place in it, and the caller keeps it.
 */
export function join(d: Doc, raw: Obj, registers: Cells): Obj {
	// Something in `raw` the app no longer read, because what it points at was gone, may be read again after the first
	// time. The second takes it out, unless a register has it.
	return placed(d, placed(d, raw, registers), registers);
}
function placed(d: Doc, raw: Obj, registers: Cells): Obj {
	const out = structuredClone(raw);
	const [filled, start, there] = [d.read(raw), all(d, {}), cut(d, raw)];
	const wanted = (c: string): unknown => {
		const r = registers[c] as unknown[] | null | undefined;
		return r ? r[0] : start.get(c);
	};
	/** Lists, and objects with a cell per key, that something changed in: where they are, and the name of a list's ids. */
	const holders = new Map<string, { at: Obj; k: string; ids?: string }>();
	for (const c of new Set([...Object.keys(there), ...Object.keys(registers)])) {
		if (same(there[c], registers[c])) continue;
		const path = JSON.parse(c) as string[];
		/** Where the walk is: a value, what the app reads there, and its rule. */
		let [at, read, rule]: [Obj, unknown, SettingRule | undefined] = [out, filled, { parts: d.rules }];
		for (const [i, k] of path.entries()) {
			const next: SettingRule | undefined = isObject(rule) && 'parts' in rule ? (own(rule.parts, k) as SettingRule | undefined) : rule === 'keys' ? 'whole' : undefined;
			const [here, rest] = [name(path.slice(0, i + 1)), path.slice(i + 1)];
			if (next === undefined || (isObject(next) && 'local' in next)) break;
			if (next === 'whole') {
				if (rest.length) break;
				const v = wanted(c);
				if (v === undefined) delete at[k];
				else at[k] = structuredClone(v);
				break;
			}
			const isList = isObject(next) && 'items' in next;
			if (isList ? !Array.isArray(at[k]) : !isObject(at[k])) at[k] = structuredClone(own(read, k)) ?? (isList ? [] : {});
			if (next === 'keys') holders.set(here, { at, k });
			if (isObject(next) && 'items' in next) {
				const list = at[k] as unknown[];
				holders.set(here, { at, k, ids: next.items });
				if (rest.length === 1) {
					const n = list.findIndex((x) => idOf(x, next.items) === rest[0]);
					const v = wanted(c);
					list.splice(n < 0 ? list.length : n, n < 0 ? 0 : 1, ...(v === undefined ? [] : [structuredClone(v)]));
				}
				break;
			}
			[at, read, rule] = [at[k] as Obj, own(read, k), next];
		}
	}
	for (const [c, { at, k, ids }] of holders) {
		const isEmpty = !Object.keys(at[k] as Obj).length;
		// Nothing in it, and nobody said it is empty: it isn't set.
		if (isEmpty && wanted(c) === undefined) delete at[k];
		if (isEmpty || !ids) continue;
		// Things the order doesn't name yet come last, in an order every device agrees on.
		const order = new Map(((wanted(c) as string[] | undefined) ?? []).map((id, i) => [id, i]));
		const rank = (x: unknown): [number, string] => {
			const id = idOf(x, ids);
			return id === null ? [Infinity, ''] : [order.get(id) ?? order.size, id];
		};
		(at[k] as unknown[]).sort((x, y) => {
			const [[a, i], [b, j]] = [rank(x), rank(y)];
			return a === b ? (i < j ? -1 : i > j ? 1 : 0) : a - b;
		});
	}
	return out;
}

const DEEPEST = 40;
const isJson = (v: unknown, deep = 0): boolean =>
	v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v) || (deep < DEEPEST && typeof v === 'object' && Object.entries(v!).every(([k, x]) => k !== '__proto__' && isJson(x, deep + 1)));

/** Whether a cell that arrived is one, also one no rule here knows. */
export function isDocCell(cell: string, value: unknown): boolean {
	try {
		const path = JSON.parse(cell) as unknown;
		if (!Array.isArray(path) || !path.length || !path.every((k) => typeof k === 'string' && k !== '__proto__') || canon(path) !== cell) return false;
	} catch {
		return false;
	}
	return value === null || (Array.isArray(value) && value.length <= 1 && isJson(value));
}
