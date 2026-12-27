import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../db';
import { collection, collectionTask, task, type CollectionFilter } from '../db/schema';
import type { TaskSummary } from './tasks';

export interface CollectionRow {
	id: string;
	name: string;
	parentId: string | null;
	filter: CollectionFilter | null;
	/** Hand-picked members; empty for smart Collections. */
	taskIds: string[];
}

export function listCollections(accountId: string): CollectionRow[] {
	const rows = db
		.select()
		.from(collection)
		.where(eq(collection.accountId, accountId))
		.orderBy(asc(collection.sortOrder), asc(collection.name))
		.all();
	const members = rows.length
		? db
				.select()
				.from(collectionTask)
				.where(inArray(collectionTask.collectionId, rows.map((r) => r.id)))
				.all()
		: [];
	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		parentId: r.parentId,
		filter: r.filter ?? null,
		taskIds: members.filter((m) => m.collectionId === r.id).map((m) => m.taskId)
	}));
}

/** What a Collection picks a Task by. */
type Pickable = Pick<TaskSummary, 'id' | 'name' | 'areaId'> & { tags: { name: string }[] };

/** Does a Task match a smart Collection's filter? Every part that is set must match. */
export function matchesFilter(t: Pickable, f: CollectionFilter): boolean {
	const tags = new Set(t.tags.map((g) => g.name.toLowerCase()));
	if (f.tags.some((g) => !tags.has(g.toLowerCase()))) return false;
	if (f.areaId && t.areaId !== f.areaId) return false;
	if (f.text && !t.name.toLowerCase().includes(f.text.toLowerCase())) return false;
	return f.tags.length > 0 || !!f.areaId || !!f.text;
}

/** Task ids in a Collection, including its sub-Collections: only those among `tasks`, so an archived or deleted one left out there isn't counted. */
export function collectionTasks(c: CollectionRow, all: CollectionRow[], tasks: Pickable[]): Set<string> {
	const ids = new Set<string>();
	const listed = new Set(tasks.map((t) => t.id));
	const add = (x: CollectionRow) => {
		if (x.filter) for (const t of tasks) if (matchesFilter(t, x.filter)) ids.add(t.id);
		for (const id of x.taskIds) if (listed.has(id)) ids.add(id);
	};
	add(c);
	for (const child of all.filter((x) => x.parentId === c.id)) add(child);
	return ids;
}

export interface CollectionInput {
	name: string;
	parentId: string | null;
	filter: CollectionFilter | null;
	taskIds: string[];
}

/** Create or update a Collection. Nesting is one level deep: a parent can't itself have a parent. */
export function saveCollection(accountId: string, id: string | null, f: CollectionInput): string | null {
	return db.transaction((tx) => {
		let parentId = f.parentId;
		if (parentId) {
			const p = tx
				.select()
				.from(collection)
				.where(and(eq(collection.id, parentId), eq(collection.accountId, accountId), isNull(collection.parentId)))
				.get();
			if (!p || p.id === id) parentId = null;
		}
		// A Collection with children can't move under another.
		if (id && parentId && tx.select({ id: collection.id }).from(collection).where(eq(collection.parentId, id)).get())
			parentId = null;
		const cid = id ?? randomUUID();
		const values = { name: f.name, parentId, filter: f.filter };
		if (id) {
			const owned = tx
				.select({ id: collection.id })
				.from(collection)
				.where(and(eq(collection.id, id), eq(collection.accountId, accountId)))
				.get();
			if (!owned) return null;
			tx.update(collection).set(values).where(eq(collection.id, id)).run();
		} else tx.insert(collection).values({ id: cid, accountId, ...values }).run();
		tx.delete(collectionTask).where(eq(collectionTask.collectionId, cid)).run();
		const owned = !f.filter && f.taskIds.length
			? tx
					.select({ id: task.id })
					.from(task)
					.where(and(eq(task.accountId, accountId), inArray(task.id, [...new Set(f.taskIds)])))
					.all()
			: [];
		for (const t of owned) tx.insert(collectionTask).values({ collectionId: cid, taskId: t.id }).run();
		return cid;
	});
}

export function deleteCollection(accountId: string, id: string) {
	db.transaction((tx) => {
		tx.update(collection)
			.set({ parentId: null })
			.where(and(eq(collection.parentId, id), eq(collection.accountId, accountId)))
			.run();
		tx.delete(collection).where(and(eq(collection.id, id), eq(collection.accountId, accountId))).run();
	});
}

/**
 * Put a deleted Collection back with its id, its hand-picked Tasks that are still there, and the Collections that were inside it.
 * What comes back can come from the page, so it is checked as a save is: the parent must be this account's own top-level
 * Collection, nesting stays one level deep, and nothing is linked unless the Collection with that id is this account's.
 */
export function restoreCollection(accountId: string, c: CollectionRow, children: string[]) {
	db.transaction((tx) => {
		const mine = (id: string) => and(eq(collection.id, id), eq(collection.accountId, accountId));
		// Only top-level Collections of this account, with none inside them, can go back inside it.
		const top = [...new Set(children)].filter((id) => id !== c.id);
		const movable = top.length
			? tx
					.select({ id: collection.id })
					.from(collection)
					.where(and(eq(collection.accountId, accountId), inArray(collection.id, top), isNull(collection.parentId)))
					.all()
					.map((x) => x.id)
					.filter((id) => !tx.select({ id: collection.id }).from(collection).where(eq(collection.parentId, id)).get())
			: [];
		let parentId = c.parentId;
		if (parentId) {
			const p = tx.select({ id: collection.id }).from(collection).where(and(mine(parentId), isNull(collection.parentId))).get();
			// A Collection with others inside can't sit inside another.
			if (!p || p.id === c.id || movable.length) parentId = null;
		}
		tx.insert(collection).values({ id: c.id, accountId, name: c.name, parentId, filter: c.filter }).onConflictDoNothing().run();
		if (!tx.select({ id: collection.id }).from(collection).where(mine(c.id)).get()) return;
		const own = c.taskIds.length ? tx.select({ id: task.id }).from(task).where(and(eq(task.accountId, accountId), inArray(task.id, c.taskIds))).all() : [];
		for (const t of own) tx.insert(collectionTask).values({ collectionId: c.id, taskId: t.id }).onConflictDoNothing().run();
		// It may be back inside another by now (it was there already); then nothing moves inside it.
		const back = tx.select({ parentId: collection.parentId }).from(collection).where(mine(c.id)).get();
		if (movable.length && !back?.parentId) tx.update(collection).set({ parentId: c.id }).where(and(eq(collection.accountId, accountId), inArray(collection.id, movable))).run();
	});
}
