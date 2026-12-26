// What an open page knows of what the server has. Each change is sent with what its fields were as the page knows
// them, and is refused when they are something else by then (habit-patch.ts, task-patch.ts): so a page must not take
// over, unseen, what another device changed meanwhile, or it would later write over it without a word.
import { withAddedElsewhere, type ChildList } from './child-sets.ts';

/** A value as text, whatever order its keys are in. */
export const ordered = (v: unknown): string =>
	JSON.stringify(v ?? null, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
export const same = (a: unknown, b: unknown) => ordered(a) === ordered(b);

/**
 * What a page knows once it has saved the fields of `set`, from what it knew and what the server had `before` that save
 * and has now (`form`). A field that had changed elsewhere by then stays as the page knew it. A list of children that
 * only had some added is taken over, as the page shows those from then on (takeAddedElsewhere) and can take them away.
 */
export function knownAfter<T extends object>(known: T, set: Partial<T>, { before, form }: { before: T; form: T }, lists: ChildList[]): T {
	const added = (k: keyof T) => {
		const list = lists.find((l) => l.key === k);
		return !!list && !!withAddedElsewhere(list, known[k], known[k], before[k], same);
	};
	const unseen = (Object.keys(form) as (keyof T)[]).filter((k) => !(k in set) && !same(known[k], before[k]) && !added(k));
	return { ...form, ...Object.fromEntries(unseen.map((k) => [k, known[k]])) };
}
