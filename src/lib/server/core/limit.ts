// The logs an actor may read: only its habits, without the Tasks, Areas and identities only habits kept from it have, and
// without text values unless it has the notes scope. Stats, Insights and every read for keys work on these alone, so
// nothing kept back can be counted, drawn or named.
import type { Dataset } from '#lib/stats/engine.ts';
import type { StatCard } from '#lib/stats/model.ts';
import { canSeeHabit, seesAll, type Actor } from './actor';
import { knownHabits, measureUnseen, unseenBy, type Unseen } from './private';

export function limitDataset(actor: Actor, ds: Dataset): Dataset {
	const notes = actor.scopes.has('notes');
	if (notes && seesAll(actor)) return ds;
	const u = unseenBy(actor);
	const text = new Set(ds.metrics.filter((m) => m.type === 'text').map((m) => m.id));
	const habits = ds.habits.filter((h) => canSeeHabit(actor, h.id));
	const ok = new Set(habits.map((h) => h.id));
	const occs = ds.occurrences.filter((o) => ok.has(o.habitId));
	const occOk = new Set(occs.map((o) => o.id));
	return {
		...ds,
		measures: ds.measures?.filter((m) => !measureUnseen(u, m)),
		areas: ds.areas.filter((a) => !u.areas.has(a.id)),
		habits,
		tasks: ds.tasks.filter((t) => !u.tasks.has(t.id)),
		metrics: ds.metrics.filter((m) => !u.tasks.has(m.taskId)),
		variants: ds.variants.filter((v) => ok.has(v.habitId)),
		occurrences: occs,
		entries: ds.entries
			.filter((e) => occOk.has(e.occurrenceId))
			.map((e) => (notes ? e : { ...e, values: Object.fromEntries(Object.entries(e.values).filter(([k]) => !text.has(k))) })),
		slips: ds.slips.filter((s) => ok.has(s.habitId)),
		cravings: ds.cravings.filter((c) => ok.has(c.habitId)),
		identitiesLeftOut: u.identities,
		parts: ds.parts?.filter((p) => !u.tasks.has(p.taskId) && !u.tasks.has(p.childTaskId))
	};
}

/**
 * Whether an actor may see a Stats card: not one about a habit kept from it or deleted for good, nor about a Task or
 * field only a habit kept from it has. `metrics` are the fields it can read (limitDataset's).
 */
export const cardSeen = (actor: Actor, u: Unseen, metrics: ReadonlySet<string>, measures: readonly { id: string; formula: string }[] = [], known = knownHabits(actor)) => (c: StatCard) =>
	c.filter.habits.every((h) => known.has(h)) &&
	!c.filter.areas.some((a) => u.areas.has(a)) &&
	!(c.what.taskId && u.tasks.has(c.what.taskId)) &&
	(!c.what.metrics.length || seesAll(actor) || c.what.metrics.some((m) => metrics.has(m))) &&
	!(c.what.name && u.fields.has(c.what.name.trim().toLowerCase())) &&
	!measures.some((m) => c.perLog === `custom:${m.id}` && measureUnseen(u, m));
