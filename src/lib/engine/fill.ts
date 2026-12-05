// Fill rules: how an open Slot picks a Task from the Library by Tags.
// Levels compare by their rank in the Tag's grouping; a missing Tag counts as 0.

export interface FillRule {
	/** Tag name -> minimum level. */
	must?: Record<string, number>;
	/** Tag name -> maximum level. */
	mustNot?: Record<string, number>;
	/** Tag names that rank a Task higher. */
	prefer?: string[];
}

export interface Candidate {
	id: string;
	tags: Record<string, number>;
	/** Last date this Task was done, YYYY-MM-DD, or null if never. */
	lastDone: string | null;
}

/** Where a level stands in its Tag's grouping (groupings.ts). */
export type Rank = (tag: string, level: number) => number;

/** Does a Task with these Tags pass a rule's must and must-not lists? */
export function matches(rule: FillRule, tags: Record<string, number>, rank: Rank): boolean {
	const level = (tag: string) => rank(tag, tags[tag] ?? 0);
	return (
		Object.entries(rule.must ?? {}).every(([t, min]) => level(t) >= rank(t, min)) &&
		Object.entries(rule.mustNot ?? {}).every(([t, max]) => level(t) <= rank(t, max))
	);
}

/**
 * Pick a Task for an open Slot.
 * 1. Keep Tasks that pass the must and must-not rules.
 * 2. Drop Tasks already used in this Occurrence.
 * 3. Rank by preferred Tags, then least recently done.
 * 4. Break ties with `tie`, a number per Task: random by default, or `seededTie` so that every copy of
 *    the data that agrees on the steps before picks the same Task for the same day.
 */
export function pickTask(
	rule: FillRule,
	library: Candidate[],
	rank: Rank,
	alreadyPicked: Set<string> = new Set(),
	tie: (taskId: string) => number = Math.random
): string | null {
	const level = (c: Candidate, tag: string) => rank(tag, c.tags[tag] ?? 0);

	const pool = library.filter((c) => !alreadyPicked.has(c.id) && matches(rule, c.tags, rank));
	if (pool.length === 0) return null;

	const score = (c: Candidate) => (rule.prefer ?? []).reduce((s, t) => s + level(c, t), 0);
	// Never-done Tasks sort first, then the oldest.
	const recency = (c: Candidate) => c.lastDone ?? '';

	const ranked = pool
		.map((c) => ({ c, s: score(c), r: recency(c), tie: tie(c.id) }))
		.sort((a, b) => b.s - a.s || a.r.localeCompare(b.r) || a.tie - b.tie);
	return ranked[0].c.id;
}

/**
 * A tie-break that is the same wherever it runs: a number in [0, 1) from the seed and the Task's id
 * (FNV-1a), whatever order the Library is read in. Seed it with the habit, the day and the Slot.
 */
export function seededTie(seed: string): (taskId: string) => number {
	return (taskId) => {
		let h = 0x811c9dc5;
		for (const ch of `${seed}|${taskId}`) {
			h ^= ch.codePointAt(0)!;
			h = Math.imul(h, 0x01000193);
		}
		return (h >>> 0) / 2 ** 32;
	};
}
