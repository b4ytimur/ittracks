// A change to a list of children (a habit's Variants and their Slots, a Task's fields and steps) sends
// the whole list, with the list as its page had it (a PATCH's `was`). The ids in that are the ids the
// page loaded. When the list changed since only by children added elsewhere (another tab, a device,
// an AI chat), the change goes through and they are kept; a child the page loaded and left out is
// taken away. Any other change since is still asked about. Pure, so it is tested alone; the lists of
// children are data, one per form.

/** A list of children in a form, by its key, with the lists inside each child. */
export interface ChildList {
	key: string;
	children?: ChildList[];
}

export const HABIT_CHILDREN: ChildList[] = [{ key: 'variants', children: [{ key: 'slots' }] }];
export const TASK_CHILDREN: ChildList[] = [{ key: 'metrics' }, { key: 'parts' }];

/** The ids a page loaded, by list key. */
export type Loaded = Record<string, string[]>;

type Row = { id?: unknown } & Record<string, unknown>;
const rows = (x: unknown, key: string): Row[] => {
	const v = (x as Record<string, unknown> | null)?.[key];
	return Array.isArray(v) ? (v as Row[]) : [];
};

/** The ids in a form, by list key, nested lists too. */
export function loadedIds(form: unknown, lists: ChildList[], into: Loaded = {}): Loaded {
	for (const l of lists)
		for (const r of rows(form, l.key)) {
			if (typeof r.id === 'string') (into[l.key] ??= []).push(r.id);
			if (l.children) loadedIds(r, l.children, into);
		}
	return into;
}

/** The form with only the children whose ids were loaded: what it was before anything was added. */
export function onlyLoaded<T>(form: T, loaded: Loaded, lists: ChildList[]): T {
	if (!form || typeof form !== 'object') return form;
	const out = { ...(form as Record<string, unknown>) };
	for (const l of lists) {
		if (!Array.isArray(out[l.key])) continue;
		const seen = new Set(loaded[l.key] ?? []);
		const kept = rows(form, l.key).filter((r) => typeof r.id === 'string' && seen.has(r.id));
		out[l.key] = l.children ? kept.map((r) => onlyLoaded(r, loaded, l.children!)) : kept;
	}
	return out as T;
}

/**
 * The submitted form, with the children `current` has that were never loaded put back at the end of
 * their list. A child that was loaded and left out stays out. Neither input is changed.
 */
export function keepAddedElsewhere<T>(submitted: T, current: unknown, loaded: Loaded, lists: ChildList[]): T {
	if (!submitted || typeof submitted !== 'object') return submitted;
	const out = { ...(submitted as Record<string, unknown>) };
	for (const l of lists) {
		const seen = new Set(loaded[l.key] ?? []);
		const mine = rows(submitted, l.key);
		const ids = new Set(mine.map((r) => r.id));
		const theirs = rows(current, l.key);
		const merged = [...mine, ...theirs.filter((c) => typeof c.id === 'string' && !seen.has(c.id) && !ids.has(c.id))];
		out[l.key] = l.children ? merged.map((r) => keepAddedElsewhere(r, theirs.find((c) => c.id === r.id), loaded, l.children!)) : merged;
	}
	return out as T;
}

/**
 * One list's change, sent with the list as the page had it. When the list has since changed only by
 * children added elsewhere, the list to save: the change, with those kept. Undefined when it changed
 * some other way, so the page asks.
 */
export function withAddedElsewhere(list: ChildList, set: unknown, was: unknown, current: unknown, same: (a: unknown, b: unknown) => boolean): unknown[] | undefined {
	const k = list.key;
	const loaded = loadedIds({ [k]: was }, [list]);
	if (!same(onlyLoaded({ [k]: current }, loaded, [list])[k], was)) return undefined;
	return keepAddedElsewhere({ [k]: set }, { [k]: current }, loaded, [list])[k] as unknown[];
}

/**
 * The page's form after a save, with the children the server has that the page never had (added
 * elsewhere) put in, so the next change sends them on. `known`: every form the page has had since
 * it loaded (what it started with, what it sent), so a child taken away here is not put back.
 * Null when there is nothing to put in.
 */
export function takeAddedElsewhere<T>(form: T, server: unknown, known: unknown[], lists: ChildList[]): T | null {
	const loaded: Loaded = {};
	for (const f of [form, ...known]) loadedIds(f, lists, loaded);
	const out = keepAddedElsewhere(form, server, loaded, lists);
	const count = (f: unknown) => Object.values(loadedIds(f, lists)).reduce((n, ids) => n + ids.length, 0);
	return count(out) > count(form) ? out : null;
}
