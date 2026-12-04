// What this browser keeps for one day (an unsent draft, the copy kept aside, a running timer) is
// stored under the day's id. A day's id can change once (src/lib/server/rekey.ts): its keys follow it.

/** The key prefixes kept per day: `<prefix><id>`, or `<prefix><id>:<more>`. */
export const DAY_KEYS = ['log-draft:', 'log-aside:', 'timer:'] as const;

type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Moves the keys of the ids a day had before to the id it has now. A key the new id already has is
 * left as it is, and so is the old one beside it, so nothing unsent is lost. Returns how many moved.
 */
export function moveDayKeys(store: Store, formerIds: readonly string[], id: string, prefixes: readonly string[] = DAY_KEYS): number {
	if (!formerIds.length) return 0;
	const keys = Array.from({ length: store.length }, (_, i) => store.key(i)).filter((k): k is string => k !== null);
	let moved = 0;
	for (const key of keys)
		for (const p of prefixes)
			for (const old of formerIds) {
				const head = p + old;
				if (key !== head && !key.startsWith(`${head}:`)) continue;
				const to = p + id + key.slice(head.length);
				const value = store.getItem(key);
				if (value === null || store.getItem(to) !== null) continue;
				store.setItem(to, value);
				store.removeItem(key);
				moved++;
			}
	return moved;
}
