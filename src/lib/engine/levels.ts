// A habit's levels (Minimum, Target, Stretch) as plans: which places of a log a level holds, how many
// sets each asks for, and which numbers. Pure, so one tap on Today, Same as last and the log screen's
// level picker all log the same plan for a level.
import { parentPath } from './parts';
import type { Level } from './streak';

/** What a place aims for at each level. Minimum and Stretch ask for the Target's where they set nothing. */
export interface LevelGoals {
	sets: number | null;
	targets: Record<string, number> | null;
	minTargets: Record<string, number> | null;
	stretchTargets: Record<string, number> | null;
	/** Absent where a level can't have its own sets (a Task inside a Task, a log kept from before). */
	minSets?: number | null;
	stretchSets?: number | null;
	/** The lowest level a Slot is part of; none (and a Task inside a Task) goes by the numbers. */
	fromLevel?: Level | null;
}

const has = (r: Record<string, number> | null | undefined) => !!r && Object.keys(r).length > 0;

/** A place gives the Minimum something of its own: a number for one of its fields, or a count of sets. */
export const ownsMinimum = (g: LevelGoals): boolean => g.minSets != null || has(g.minTargets);

/** A place a Minimum day is said to hold: marked part of every level, or (not marked) with a Minimum of its own. */
const namesMinimum = (g: LevelGoals): boolean => g.fromLevel === 'minimum' || (g.fromLevel == null && ownsMinimum(g));

/** Levels from the lowest up: a Slot from a level is part of it and of those above. */
const RANK: Record<Level, number> = { minimum: 0, target: 1, stretch: 2 };

/** Sets to log at a level: the level's own count, else the Target's. */
export const setsAt = (g: LevelGoals, level: Level | null): number | null =>
	(level === 'minimum' ? g.minSets : level === 'stretch' ? g.stretchSets : null) ?? g.sets;

/**
 * The numbers a level asks for at a place, by field. Stretch, and a Minimum the place gives no number to, ask for
 * the Target's where they set none. `strict`: a place with Minimum numbers asks for only those, so a short day never
 * holds a full day's numbers (one tap, the level picker); off, the rest keep their Target (a fallback for Same as last).
 */
export function numbersAt(g: LevelGoals, level: Level | null, strict = true): Record<string, number> {
	const own = level === 'minimum' ? g.minTargets : level === 'stretch' ? g.stretchTargets : null;
	if (strict && level === 'minimum' && has(own)) return { ...own };
	return { ...(g.targets ?? {}), ...(own ?? {}) };
}

/**
 * The places a level holds, by path (null is Target). A Slot marked from a level (`fromLevel`) is part of that level
 * and those above it: from Stretch, an extra only a Stretch day holds; from Target, never on a Minimum day; from the
 * Minimum, on every day. A Slot not marked goes by its numbers: when some place gives the Minimum a number or a count
 * of sets, or is marked from the Minimum, the Minimum holds those places, the Tasks they sit in, and the Yes or no
 * ticks among them, and the rest are not part of a short day. When none does, the Minimum holds what the Target does.
 * A Task inside a Task goes with the one it is inside.
 */
export function placesAt<P extends LevelGoals & { path: string }>(places: P[], level: Level | null, tickOnly: (p: P) => boolean): Set<string> {
	const lv: Level = level ?? 'target';
	const reaches = (p: P) => p.fromLevel == null || RANK[p.fromLevel] <= RANK[lv];
	const out = new Set<string>();
	if (lv !== 'minimum' || !places.some(namesMinimum)) {
		for (const p of places) {
			const up = parentPath(p.path);
			if ((up === null && reaches(p)) || (up !== null && out.has(up))) out.add(p.path);
		}
		return out;
	}
	// A place named for the Minimum, and every Task above it.
	const named = new Set<string>();
	for (const p of places) if (namesMinimum(p)) for (let at: string | null = p.path; at !== null && !named.has(at); at = parentPath(at)) named.add(at);
	for (const p of places) {
		const up = parentPath(p.path);
		if ((up === null || out.has(up)) && reaches(p) && (named.has(p.path) || tickOnly(p))) out.add(p.path);
	}
	return out;
}
