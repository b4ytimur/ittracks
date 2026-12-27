import { fail } from '@sveltejs/kit';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { metric, task, taskPart } from '#lib/server/db/schema.ts';
import { userToday } from '#lib/server/today.ts';
import { effectiveUnit } from '#lib/units.ts';
import { duplicateTask, listTagNames, listTasks, renameTask, setTaskArchived, taskUsage } from '#lib/server/repo/tasks.ts';
import { trash } from '#lib/server/trash.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import { collectionTasks, listCollections } from '#lib/server/repo/collections.ts';
import { initialState } from '#lib/views.ts';
import type { Actions, PageServerLoad } from './$types';
import { lockable, lockActions, seenRows, seenTags } from '#lib/server/withhold.ts';
import { shownViews } from '#lib/server/shown-views.ts';

export const load: PageServerLoad = lockable(({ locals, url, cookies }) => {
	const accountId = locals.account!.id;
	// Every Task, the archived and the deleted ones still to be put back too: the view's "and the archived" shows them.
	const tasks = listTasks(accountId, { archived: true, deleted: true });
	const usage = taskUsage(accountId, locals.privacy?.locked);
	const collections = listCollections(accountId);
	const views = shownViews(locals);
	/** Collections as listed: one inside another that isn't shown stands at the top. */
	const parents = new Set(seenRows(locals, collections).map((c) => c.id));
	// The old ?archived link still works: it turns the archived on, as the sentence's "and the archived" does.
	const initial = initialState(views, 'library');
	if (url.searchParams.has('archived')) initial.archived = true;
	return {
		tasks: tasks.map((t) => ({
			...t,
			createdAt: t.createdAt.getTime(),
			deleteAfter: t.deleteAfter?.getTime() ?? null,
			usedIn: usage.get(t.id)?.habits.map((h) => h.name) ?? [],
			lastLogged: usage.get(t.id)?.lastLogged ?? null,
			timesLogged: usage.get(t.id)?.timesLogged ?? 0
		})),
		tags: seenTags(locals, listTagNames(accountId)),
		areas: listAreas(accountId),
		collections: collections.map((c) => ({
			id: c.id,
			name: c.name,
			parentId: c.parentId && parents.has(c.parentId) ? c.parentId : null,
			smart: !!c.filter,
			taskIds: [...collectionTasks(c, collections, tasks)]
		})),
		views,
		initial,
		/** For the bulk bar: today, and each Task's number fields with their units (Change a unit). */
		today: userToday(accountId, cookies.get('tz')),
		numberFields: db
			.select({ taskId: metric.taskId, name: metric.name, type: metric.type, unit: metric.unit })
			.from(metric)
			.innerJoin(task, eq(metric.taskId, task.id))
			.where(and(eq(task.accountId, accountId), eq(metric.archived, false), inArray(metric.type, ['number', 'count', 'duration'])))
			.all()
			.map((m) => ({ taskId: m.taskId, name: m.name, unit: effectiveUnit(m) })),
		/** Library Tasks inside other Tasks: a unit change reaches their fields too. */
		inside: db
			.select({ taskId: taskPart.taskId, childTaskId: taskPart.childTaskId })
			.from(taskPart)
			.innerJoin(task, eq(taskPart.taskId, task.id))
			.where(and(eq(task.accountId, accountId), eq(taskPart.archived, false), ne(taskPart.id, taskPart.childTaskId)))
			.all()
	};
});

/** A Task's ⋯ on the list: rename, archive, duplicate and delete in place, the same as the Task editor does. */
export const actions: Actions = lockActions({
	rename: async ({ request, locals }) => {
		const f = await request.formData();
		const r = renameTask(locals.account!.id, String(f.get('id') ?? ''), String(f.get('name') ?? ''));
		if ('error' in r) return fail(400, { error: r.error });
		return { renamed: r.name };
	},
	archive: async ({ request, locals }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!setTaskArchived(locals.account!.id, id, true)) return fail(404, { error: 'No such Task' });
		return { archived: id };
	},
	unarchive: async ({ request, locals }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!setTaskArchived(locals.account!.id, id, false)) return fail(404, { error: 'No such Task' });
		return { unarchived: id };
	},
	/** A copy beside it, with its fields, tags and Collections; it says the copy, for its name box and its Undo. */
	duplicate: async ({ request, locals }) => {
		const accountId = locals.account!.id;
		const copy = duplicateTask(accountId, String((await request.formData()).get('id') ?? ''));
		if (!copy) return fail(404, { error: 'That Task is gone' });
		return { id: copy, name: listTasks(accountId).find((t) => t.id === copy)?.name ?? '' };
	},
	/** Delete with its logs, put back with Undo until a day later (src/lib/server/trash.ts). */
	delete: async ({ request, locals, cookies }) => {
		const accountId = locals.account!.id;
		const deleted = trash(accountId, 'task', String((await request.formData()).get('id') ?? ''), userToday(accountId, cookies.get('tz')));
		return deleted ? { deleted } : fail(404, { error: 'That Task is gone' });
	}
});
