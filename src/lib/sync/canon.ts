// One text for one value, whatever order an object's keys were made in (RFC 8785, the JSON
// Canonicalization Scheme). Two devices compare values by it, and break ties between them by it.
export function canon(v: unknown): string {
	if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
	if (typeof v === 'number') {
		if (!Number.isFinite(v)) throw new TypeError(`Not a JSON number: ${v}`);
		return JSON.stringify(v);
	}
	if (Array.isArray(v)) return `[${v.map((x) => canon(x ?? null)).join(',')}]`;
	if (typeof v === 'object') {
		const o = v as Record<string, unknown>;
		// The default sort is by UTF-16 code unit, as the RFC asks.
		const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
		return `{${keys.map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
	}
	throw new TypeError(`Not a JSON value: ${typeof v}`);
}

/** The same value. */
export const same = (a: unknown, b: unknown) => a === b || canon(a ?? null) === canon(b ?? null);
