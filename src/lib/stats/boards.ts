// Moving a Stats board among its tabs (BoardTabs.svelte): the places Move… offers, and what the band says after. And
// what it says when the board's range or filter changes.
import { moveBy, moveKey } from '#lib/ui/list.ts';
import { rangeLabel, type BoardFilter } from './model';

export interface Named {
	id: string;
	name: string;
}

/** Where Move… can put a board: First, then After each other board, leaving out the place it already has. */
export function boardPlaces(boards: Named[], id: string): { label: string; order: string[] }[] {
	const ids = boards.map((b) => b.id);
	const i = ids.indexOf(id);
	if (i < 0) return [];
	const first = i > 0 ? [{ label: 'First', order: [id, ...ids.filter((x) => x !== id)] }] : [];
	return [...first, ...boards.filter((b) => b.id !== id && b.id !== ids[i - 1]).map((b) => ({ label: `After ${b.name}`, order: moveKey(ids, id, b.id, 'after') }))];
}

/** The band's line once a board moved to `order`: where it stands now, by the board before it, or first (Move…'s own word). */
export function movedSaid(boards: Named[], order: string[], id: string): string {
	const name = (x: string) => boards.find((b) => b.id === x)?.name ?? '';
	const i = order.indexOf(id);
	return i > 0 ? `Moved “${name(id)}” after “${name(order[i - 1])}”.` : `Moved “${name(id)}” first.`;
}

/** The order Alt with ← or → on a focused tab asks for: one place the way the tabs read (flipped right to left), the same
 *  order at an edge. Null for any other key, so the key keeps its own job; Alt + ← is the browser's Back otherwise. */
export function keyMoved(ids: string[], id: string, k: { key: string; altKey: boolean }, rtl: boolean): string[] | null {
	if (!k.altKey || (k.key !== 'ArrowLeft' && k.key !== 'ArrowRight')) return null;
	return moveBy(ids, id, (k.key === 'ArrowLeft') !== rtl ? -1 : 1);
}

/** How many filters a board has on: Filter's count. */
export const filtersOn = (f: BoardFilter) => f.areas.length + f.tags.length + (f.habit ? 1 : 0) + (f.identity ? 1 : 0) + (f.direction !== 'all' ? 1 : 0);

/** The band's line once a board's range pill or Filter changed it: the range by name; the filter changed, or cleared. */
export function boardSaid(name: string, p: { range: string } | { filter: BoardFilter }): string {
	if ('range' in p) {
		const r = rangeLabel(p.range);
		return `Changed the range of “${name}” to ${r[0].toLowerCase()}${r.slice(1)}.`;
	}
	return filtersOn(p.filter) ? `Changed the filter of “${name}”.` : `Cleared the filter of “${name}”.`;
}

/** A copy's name: the board's, with "(copy)", within a board name's 40 letters. */
export const copyName = (name: string): string => `${name.length > 33 ? name.slice(0, 33).trimEnd() : name} (copy)`;

/** Habits for a pick list (a card's habits, the board's One habit): the live ones first, then the archived ones, whose
 *  logs a card can still read. Each keeps its place within its part. */
export const liveFirst = <T extends { archived: boolean }>(habits: T[]): T[] => [...habits.filter((h) => !h.archived), ...habits.filter((h) => h.archived)];

/** A habit's name in a pick list, saying when it is archived. */
export const habitPick = (h: { name: string; archived: boolean }): string => (h.archived ? `${h.name} (archived)` : h.name);
