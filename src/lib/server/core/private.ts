// Private habits: a key without private access works as if they weren't there. Which habits that
// is gets worked out when the key is used (so a habit marked private later is kept from it at once),
// and canSeeHabit leaves them out everywhere. What is inside a private group or routine is private
// with it. The Tasks, Areas and identities only they have are left out too, so their names don't give them away.
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { entry, habit, habitIdentity, metric, occurrence, slot, task, taskPart, variant } from '../db/schema';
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
}
const NOTHING: Unseen = { tasks: new Set(), areas: new Set(), identities: new Set(), fields: new Set() };

/**
 * What is kept from this actor beside the habits themselves: the Tasks, Areas, identities and field names only habits it
 * can't see use. One another habit uses too, or none does, stays. Nothing when it sees every habit.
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
	const low = (m: { name: string }) => m.name.trim().toLowerCase();
	const fields = only(named.filter((m) => tasks.has(m.taskId)).map(low), named.filter((m) => !tasks.has(m.taskId)).map(low));
	return { tasks, areas, identities, fields };
}

/** The Tasks kept from this actor (unseenBy). */
export const hiddenTasks = (actor: Actor): ReadonlySet<string> => unseenBy(actor).tasks;

/** Whether a measure names a field only Tasks kept from the actor have. */
export const measureUnseen = (u: Pick<Unseen, 'fields'>, m: { formula: string }) => u.fields.size > 0 && [...m.formula.matchAll(/\[([^\]]+)\]/g)].some((x) => u.fields.has(x[1].trim().toLowerCase()));
