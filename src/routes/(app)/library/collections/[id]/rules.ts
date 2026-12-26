// What a Collection's page works with, kept apart from the page so it can be tested: the Collection as the page edits
// it, whether a smart one has a rule, which Tasks it catches, and what is missing before it can save.

export const NAME_MAX = 60;

export interface Filter {
	tags: string[];
	areaId: string | null;
	text: string;
}

export interface CollectionDraft {
	name: string;
	parentId: string | null;
	smart: boolean;
	filter: Filter;
	taskIds: string[];
}

export interface TaskRow {
	id: string;
	name: string;
	tags: { name: string; level: number }[];
	areaId: string | null;
}

/** A stored Collection as the page edits it; a hand-picked one keeps an empty rule, ready for Smart. */
export const draftOf = (c: { name: string; parentId: string | null; filter: Filter | null; taskIds: string[] }): CollectionDraft => ({
	name: c.name,
	parentId: c.parentId,
	smart: !!c.filter,
	filter: { tags: [...(c.filter?.tags ?? [])], areaId: c.filter?.areaId ?? null, text: c.filter?.text ?? '' },
	taskIds: [...c.taskIds]
});

/** A smart Collection needs at least one of a tag, an Area or a word. */
export const hasRule = (f: Filter) => f.tags.length > 0 || !!f.areaId || !!f.text.trim();

/** What a Collection's Tasks are, as saved: a smart one's rule, or a hand-picked one's Tasks. The other part is kept aside for a switch back. */
export const heldTasks = (d: CollectionDraft) => (d.smart ? { smart: true, filter: d.filter } : { smart: false, taskIds: d.taskIds });

/**
 * The Tasks line of a saved Collection, sent whole once what it holds changed, and what its Undo sends back. The server
 * keeps no picks for a smart Collection, so Hand-picked again, or an Undo, must send them. Null while nothing changed.
 */
export function tasksChange(f: CollectionDraft, base: CollectionDraft) {
	if (JSON.stringify(heldTasks(f)) === JSON.stringify(heldTasks(base))) return null;
	const whole = (d: CollectionDraft) => ({ smart: d.smart, filter: { tags: [...d.filter.tags], areaId: d.filter.areaId, text: d.filter.text }, taskIds: [...d.taskIds] });
	return { set: whole(f), was: whole(base) };
}

/**
 * The Tasks picked `now`, with what a page did to the picks it had (`was`, then `set`): the ones it added go in and the
 * ones it took out go. What was picked or taken out elsewhere since the page loaded stays so.
 */
export function picksAfter(now: readonly string[], was: readonly string[], set: readonly string[]): string[] {
	const [had, has] = [new Set(was), new Set(set)];
	return [...new Set([...now.filter((id) => has.has(id) || !had.has(id)), ...set.filter((id) => !had.has(id))])];
}

/** The Tasks a rule catches: every tag (any case), the Area, and the word in the name. None while there is no rule. */
export function caught<T extends TaskRow>(tasks: readonly T[], f: Filter): T[] {
	if (!hasRule(f)) return [];
	const word = f.text.trim().toLowerCase();
	return tasks.filter((t) => {
		const tags = new Set(t.tags.map((g) => g.name.toLowerCase()));
		return f.tags.every((g) => tags.has(g.toLowerCase())) && (!f.areaId || t.areaId === f.areaId) && (!word || t.name.toLowerCase().includes(word));
	});
}

/** What stops it from saving now, said as what to do, or ''. */
export function problemOf(d: Pick<CollectionDraft, 'name' | 'smart' | 'filter'>): string {
	if (!d.name.trim()) return 'Name the Collection first.';
	if (d.name.trim().length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters or fewer.`;
	if (d.smart && !hasRule(d.filter)) return 'Pick a tag, an Area or a word first, so it has a rule.';
	return '';
}

/** Tasks found by a search over their names, tags and Area. */
export function found<T extends TaskRow>(tasks: readonly T[], q: string, areaName: (id: string | null) => string | undefined): T[] {
	const s = q.trim().toLowerCase();
	if (!s) return [...tasks];
	return tasks.filter((t) => t.name.toLowerCase().includes(s) || t.tags.some((g) => g.name.toLowerCase().includes(s)) || !!areaName(t.areaId)?.toLowerCase().includes(s));
}

/** A new tag for the rule, in the spelling a Task already has when one does; '' when it is empty or already there. */
export function ruleTag(typed: string, known: readonly string[], have: readonly string[]): string {
	const name = typed.trim().slice(0, 40);
	if (!name || have.some((t) => t.toLowerCase() === name.toLowerCase())) return '';
	return known.find((t) => t.toLowerCase() === name.toLowerCase()) ?? name;
}
