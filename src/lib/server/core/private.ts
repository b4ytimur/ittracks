// Private habits: a key without private access works as if they weren't there. Which habits that
// is gets worked out when the key is used (so a habit marked private later is kept from it at once),
// and canSeeHabit leaves them out everywhere. What is inside a private group or routine is private
// with it. What only they have (Tasks, Areas, identities, fields, tags, Collections) is left out too, so its name
// doesn't give them away.
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { db } from '../db';
import { entry, habit, habitIdentity, metric, occurrence, slot, tag, task, taskPart, taskTag, variant } from '../db/schema';
import { collectionTasks, listCollections } from '../repo/collections';
import type { FillRule } from '#lib/engine/fill.ts';
import { canSeeHabit, seesAll, type Actor } from './actor';

/** The habits marked private, and every habit inside one of them, to any depth. */
export function privateHabitIds(accountId: string): Set<string> {
	const rows = db.select({ id: habit.id, parentId: habit.parentId, private: habit.private }).from(habit).where(eq(habit.accountId, accountId)).all();
	const out = new Set(rows.filter((h) => h.private).map((h) => h.id));
	for (let grew = out.size > 0; grew; ) {
		grew = false;
		for (const h of rows)
			if (h.parentId && out.has(h.parentId) && !out.has(h.id)) {
				out.add(h.id);
				grew = true;
			}
	}
	return out;
}

/** The habits an actor may be told of, by id with their names: those there are, without the ones kept from it. One deleted for good is no longer among them. */
export const knownHabits = (actor: Actor): Map<string, string> =>
	new Map(db.select({ id: habit.id, name: habit.name }).from(habit).where(eq(habit.accountId, actor.accountId)).all().filter((h) => canSeeHabit(actor, h.id)).map((h) => [h.id, h.name]));

/** The Tasks these habits' Slots use (and these others), and every Task inside those, to any depth. */
function tasksOf(habitIds: string[], parts: { taskId: string; childTaskId: string }[], others: string[] = []): Set<string> {
	const used = new Set([
		...others,
		...(habitIds.length
			? db
					.select({ taskId: slot.taskId })
					.from(slot)
					.innerJoin(variant, eq(slot.variantId, variant.id))
					.where(inArray(variant.habitId, habitIds))
					.all()
					.map((r) => r.taskId)
					.filter((x): x is string => !!x)
			: [])
	]);
	for (let grew = true; grew; ) {
		grew = false;
		for (const p of parts)
			if (used.has(p.taskId) && !used.has(p.childTaskId)) {
				used.add(p.childTaskId);
				grew = true;
			}
	}
	return used;
}

/** The Tasks these habits' logs hold: also one taken out of the plan since, swapped in for a day, or picked by a Slot. */
const loggedTasks = (habitIds: string[], among?: string[]) =>
	habitIds.length && (!among || among.length)
		? db
				.selectDistinct({ taskId: entry.taskId })
				.from(entry)
				.innerJoin(occurrence, eq(entry.occurrenceId, occurrence.id))
				.where(and(inArray(occurrence.habitId, habitIds), among ? inArray(entry.taskId, among) : undefined))
				.all()
				.map((r) => r.taskId)
		: [];

/** What only habits kept from an actor have, so its name would give one away. */
export interface Unseen {
	tasks: ReadonlySet<string>;
	areas: ReadonlySet<string>;
	identities: ReadonlySet<string>;
	/** Names of fields only those Tasks have, in lower case: a measure's formula can name one. */
	fields: ReadonlySet<string>;
	/** Tags only those Tasks have, by their name in lower case, each with its ids. */
	tags: ReadonlyMap<string, readonly string[]>;
	/** Collections with nothing in them but those Tasks, or that pick by such a tag or Area. */
	collections: ReadonlySet<string>;
}
const NOTHING: Unseen = { tasks: new Set(), areas: new Set(), identities: new Set(), fields: new Set(), tags: new Map(), collections: new Set() };

const low = (s: string) => s.trim().toLowerCase();

type Tagged = { taskId: string; name: string };
const taggedIn = (accountId: string): Tagged[] => db.select({ taskId: taskTag.taskId, name: tag.name }).from(taskTag).innerJoin(tag, eq(taskTag.tagId, tag.id)).where(eq(tag.accountId, accountId)).all();

/** Tags that are only on these Tasks. One an auto-filled Slot of another habit (`others`) picks by is that habit's word too. */
function tagsOnly(accountId: string, on: Tagged[], tasks: ReadonlySet<string>, others: string[]): Map<string, string[]> {
	const theirs = new Set(on.filter((t) => tasks.has(t.taskId)).map((t) => low(t.name)));
	if (!theirs.size) return new Map();
	for (const t of on) if (!tasks.has(t.taskId)) theirs.delete(low(t.name));
	const rules = others.length
		? db.select({ rule: slot.fillRule }).from(slot).innerJoin(variant, eq(slot.variantId, variant.id)).where(and(inArray(variant.habitId, others), isNotNull(slot.fillRule))).all()
		: [];
	for (const r of rules as { rule: FillRule }[]) for (const name of [...Object.keys(r.rule.must ?? {}), ...Object.keys(r.rule.mustNot ?? {}), ...(r.rule.prefer ?? [])]) theirs.delete(low(name));
	const out = new Map<string, string[]>();
	for (const t of db.select({ id: tag.id, name: tag.name }).from(tag).where(eq(tag.accountId, accountId)).all()) if (theirs.has(low(t.name))) out.set(low(t.name), [...(out.get(low(t.name)) ?? []), t.id]);
	return out;
}

/** Collections that pick by a tag or an Area only these Tasks' habits have, or hold these Tasks and no other. An empty one says nothing of them. */
function collectionsOnly(accountId: string, on: Tagged[], tasks: ReadonlySet<string>, areas: ReadonlySet<string>, tags: ReadonlyMap<string, unknown>): Set<string> {
	const all = tasks.size || areas.size ? listCollections(accountId) : [];
	if (!all.length) return new Set();
	const byTask = new Map<string, Tagged[]>();
	for (const t of on) byTask.set(t.taskId, [...(byTask.get(t.taskId) ?? []), t]);
	const library = db
		.select({ id: task.id, name: task.name, areaId: task.areaId })
		.from(task)
		.where(and(eq(task.accountId, accountId), isNull(task.parentTaskId)))
		.all()
		.map((t) => ({ ...t, tags: byTask.get(t.id) ?? [] }));
	return new Set(
		all
			.filter((c) => {
				if (c.filter && (c.filter.tags.some((t) => tags.has(low(t))) || (c.filter.areaId && areas.has(c.filter.areaId)))) return true;
				const held = [...collectionTasks(c, all, library)];
				return held.length > 0 && held.every((id) => tasks.has(id));
			})
			.map((c) => c.id)
	);
}

/**
 * What is kept from this actor beside the habits themselves: the Tasks, Areas, identities, field names, tags and
 * Collections only habits it can't see use. One another habit uses too, or none does, stays. Nothing when it sees every habit.
 */
export function unseenBy(actor: Actor): Unseen {
	if (seesAll(actor)) return NOTHING;
	const habits = db.select({ id: habit.id, areaId: habit.areaId }).from(habit).where(eq(habit.accountId, actor.accountId)).all();
	const hidden = habits.filter((h) => !canSeeHabit(actor, h.id));
	if (!hidden.length) return NOTHING;
	const others = habits.filter((h) => canSeeHabit(actor, h.id));
	const ids = (hs: { id: string }[]) => hs.map((h) => h.id);
	const all = db.select({ id: task.id, parentTaskId: task.parentTaskId, areaId: task.areaId }).from(task).where(eq(task.accountId, actor.accountId)).all();
	const parts = db.select({ taskId: taskPart.taskId, childTaskId: taskPart.childTaskId }).from(taskPart).innerJoin(task, eq(taskPart.taskId, task.id)).where(eq(task.accountId, actor.accountId)).all();
	const planned = tasksOf(ids(others), parts);
	const theirs = [...tasksOf(ids(hidden), parts, loggedTasks(ids(hidden)))].filter((id) => !planned.has(id));
	// What another habit logged once is its Task too, and what is inside it.
	const logged = tasksOf([], parts, loggedTasks(ids(others), theirs));
	const tasks = new Set(theirs.filter((id) => !logged.has(id)));
	for (const t of all) if (t.parentTaskId && tasks.has(t.parentTaskId)) tasks.add(t.id);

	const only = (mine: (string | null)[], rest: (string | null)[]) => new Set(mine.filter((x): x is string => !!x && !rest.includes(x)));
	const areas = only(hidden.map((h) => h.areaId), [...others.map((h) => h.areaId), ...all.filter((t) => !tasks.has(t.id)).map((t) => t.areaId)]);
	const links = db.select({ habitId: habitIdentity.habitId, identityId: habitIdentity.identityId }).from(habitIdentity).innerJoin(habit, eq(habitIdentity.habitId, habit.id)).where(eq(habit.accountId, actor.accountId)).all();
	const seen = (l: { habitId: string }) => canSeeHabit(actor, l.habitId);
	const identities = only(links.filter((l) => !seen(l)).map((l) => l.identityId), links.filter(seen).map((l) => l.identityId));
	const named = tasks.size ? db.select({ taskId: metric.taskId, name: metric.name }).from(metric).innerJoin(task, eq(metric.taskId, task.id)).where(eq(task.accountId, actor.accountId)).all() : [];
	const fields = only(named.filter((m) => tasks.has(m.taskId)).map((m) => low(m.name)), named.filter((m) => !tasks.has(m.taskId)).map((m) => low(m.name)));
	const tagged = tasks.size || areas.size ? taggedIn(actor.accountId) : [];
	const tags = tagsOnly(actor.accountId, tagged, tasks, ids(others));
	return { tasks, areas, identities, fields, tags, collections: collectionsOnly(actor.accountId, tagged, tasks, areas, tags) };
}

/** The Tasks kept from this actor (unseenBy). */
export const hiddenTasks = (actor: Actor): ReadonlySet<string> => unseenBy(actor).tasks;

/** Whether a measure names a field only Tasks kept from the actor have. */
export const measureUnseen = (u: Pick<Unseen, 'fields'>, m: { formula: string }) => u.fields.size > 0 && [...m.formula.matchAll(/\[([^\]]+)\]/g)].some((x) => u.fields.has(low(x[1])));
