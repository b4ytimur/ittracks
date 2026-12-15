// Private habits: a key without private access works as if they weren't there. Which habits that
// is gets worked out when the key is used (so a habit marked private later is kept from it at once),
// and canSeeHabit leaves them out everywhere. What is inside a private group or routine is private
// with it. The Tasks only they use are left out too, so their names don't give them away.
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { habit, slot, task, taskPart, variant } from '../db/schema';
import type { Actor } from './actor';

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

/** The Tasks these habits' Slots use, and every Task inside those, to any depth. */
function tasksOf(habitIds: string[], parts: { taskId: string; childTaskId: string }[]): Set<string> {
	const used = new Set(
		habitIds.length
			? db
					.select({ taskId: slot.taskId })
					.from(slot)
					.innerJoin(variant, eq(slot.variantId, variant.id))
					.where(inArray(variant.habitId, habitIds))
					.all()
					.map((r) => r.taskId)
					.filter((x): x is string => !!x)
			: []
	);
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

/**
 * The Tasks kept from this actor: those only its hidden habits use (and what is inside them, and
 * their steps). A Task another habit uses too, or none does, stays. Empty when nothing is hidden.
 */
export function hiddenTasks(actor: Actor): Set<string> {
	if (!actor.hidden?.size) return new Set();
	const all = db.select({ id: task.id, parentTaskId: task.parentTaskId }).from(task).where(eq(task.accountId, actor.accountId)).all();
	const parts = db.select({ taskId: taskPart.taskId, childTaskId: taskPart.childTaskId }).from(taskPart).innerJoin(task, eq(taskPart.taskId, task.id)).where(eq(task.accountId, actor.accountId)).all();
	const others = db.select({ id: habit.id }).from(habit).where(eq(habit.accountId, actor.accountId)).all().map((h) => h.id).filter((id) => !actor.hidden!.has(id));
	const seen = tasksOf(others, parts);
	const kept = [...tasksOf([...actor.hidden], parts)].filter((id) => !seen.has(id));
	const out = new Set(kept);
	for (const t of all) if (t.parentTaskId && out.has(t.parentTaskId)) out.add(t.id);
	return out;
}
