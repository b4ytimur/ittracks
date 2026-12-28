import { userToday } from '#lib/server/today.ts';
import { trash } from '#lib/server/trash.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { firstError } from '#lib/forms.ts';
import { ownPath } from '#lib/own-path.ts';
import {
	archivedFields,
	blankTask,
	libraryForParts,
	duplicateTask,
	getTaskForm,
	listTagNames,
	setTaskArchived,
	taskUsage
} from '#lib/server/repo/tasks.ts';
import { taskLoggedLists } from '#lib/server/history.ts';
import { appActor } from '#lib/server/core/actor.ts';
import type { UnitChoice } from '#lib/units.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import { listCollections, saveCollection } from '#lib/server/repo/collections.ts';
import { addTag, listTags } from '#lib/server/repo/tags.ts';
import { getGroupings, getPacks, getTaskTypes, saveSettings } from '#lib/server/settings.ts';
import { ownTypes } from '#lib/server/settings-patch.ts';
import { groupTable } from '#lib/groupings.ts';
import { fieldsSaid, fixedType, PLAIN_TASK_TYPES, taskTypeSchema, typeSaveTarget } from '#lib/task-types.ts';
import { PACKS } from '#lib/packs.ts';
import { db } from '#lib/server/db/index.ts';
import { task } from '#lib/server/db/schema.ts';
import { and, eq } from 'drizzle-orm';
import { catalogFor, getStats, itemsFor, statsContext } from '#lib/server/stats.ts';
import { getViews } from '#lib/server/settings.ts';
import { taskCards } from '#lib/stats/auto.ts';
import { saveTaskChecked } from '#lib/server/core/save.ts';
import type { Actions, PageServerLoad } from './$types';
import { lockable, lockActions, seenRows, seenTags } from '#lib/server/withhold.ts';

/** The most Task types of one's own there can be, as Settings keeps them (settings-patch: taskTypes). */
const MOST_TYPES = 60;

/** Charts of everything this Task has logged (its history, from the stats engine). */
function taskHistory(accountId: string, taskId: string, tz: string | undefined, locked: ReadonlySet<string> | undefined) {
	const { P, today } = statsContext(accountId, tz, locked);
	const t = P.tasks.get(taskId);
	if (!t || !(P.logsByTask.get(taskId) ?? []).length) return null;
	const s = getStats(accountId);
	const catalog = catalogFor(accountId, P);
	return { items: itemsFor(taskCards(P, t), P, { catalog, stats: s, hidden: getViews(accountId).hidden, today }), catalog, measures: s.measures };
}

export const load: PageServerLoad = lockable(({ locals, params, url, cookies }) => {
	const accountId = locals.account!.id;
	const isNew = params.id === 'new';
	const form = isNew ? blankTask() : getTaskForm(accountId, params.id);
	if (!form) error(404, 'Task not found');
	const collections = seenRows(locals, listCollections(accountId));
	if (isNew) {
		const area = url.searchParams.get('area');
		if (area) form.areaId = area;
		const c = collections.find((x) => x.id === url.searchParams.get('collection'));
		// A hand-picked one takes the new Task in; a smart one gives it its tags (at a middle level) and Area, so it matches.
		if (c && !c.filter) form.collectionIds = [c.id];
		if (c?.filter) {
			const where = Object.fromEntries(listTags(accountId).map((t) => [t.name.toLowerCase(), t.grouping]));
			const table = groupTable(getGroupings(accountId), where);
			form.tags = c.filter.tags.map((name) => {
				const levels = table.of(name).levels.filter((l) => !l.off);
				return { name, level: levels[Math.floor(levels.length / 2)]?.id ?? 1 };
			});
			if (c.filter.areaId) form.areaId = c.filter.areaId;
		}
	}
	const row = isNew
		? null
		: db.select({ a: task.archived, gone: task.deleteAfter }).from(task).where(and(eq(task.id, params.id), eq(task.accountId, accountId))).get();
	return {
		isNew,
		taskId: params.id,
		task: form,
		archived: !!row?.a,
		/** Deleted: when it goes for good (ms), so the page can offer Put back. */
		deleteAfter: row?.gone?.getTime() ?? null,
		allTags: seenTags(locals, listTagNames(accountId)),
		areas: listAreas(accountId),
		/** Every Collection: hand-picked ones can be chosen, smart ones are named. */
		collections: collections.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId, smart: !!c.filter })),
		types: getTaskTypes(accountId),
		/** Fields taken off with logs kept: Put back brings one back as it was. */
		archivedFields: isNew ? [] : archivedFields(accountId, params.id),
		usage: isNew ? null : (taskUsage(accountId, locals.privacy?.locked).get(params.id) ?? { habits: [], inside: [], lastLogged: null, timesLogged: 0 }),
		/** Fields with logged values, parts with logs under them and options picked: the history policies guard their edits. */
		logged: isNew ? { metrics: [] as string[], parts: [] as string[], options: [] as string[] } : taskLoggedLists(params.id),
		/** Library Tasks that can go inside this one, with what the part editor needs of each. */
		library: libraryForParts(accountId, isNew ? null : params.id),
		history: isNew ? null : taskHistory(accountId, params.id, cookies.get('tz'), locals.privacy?.locked)
	};
});

/** The editor's pick per Metric id for a unit change on a field with logged values. */
const unitChoice = z.record(z.string().uuid(), z.enum(['convert', 'relabel']));

/** A Task's fields as a type: the type's own shape, with no key or description yet, and the type it replaces, if one. */
const savedType = z.object({
	replace: z.string().max(60).nullable().default(null),
	type: taskTypeSchema.omit({ key: true, description: true })
});

const field = async (request: Request, name: string) => String((await request.formData()).get(name) ?? '');
const parse = (s: string): unknown => {
	try {
		return JSON.parse(s);
	} catch {
		return null;
	}
};

export const actions: Actions = lockActions({
	save: async ({ request, locals, params, url, cookies }) => {
		const form = await request.formData();
		let json: unknown;
		let unitChoices: Record<string, UnitChoice> = {};
		try {
			json = JSON.parse(String(form.get('payload')));
			unitChoices = unitChoice.parse(JSON.parse(String(form.get('units') ?? '{}')));
		} catch {
			return fail(400, { error: 'Could not read the form.' });
		}
		const accountId = locals.account!.id;
		const editing = params.id === 'new' ? null : params.id;
		// The checks, the save and the unit-change events are shared with setup (src/lib/server/core/save.ts).
		const r = saveTaskChecked(appActor(accountId, cookies.get('tz')), editing, json, unitChoices);
		if ('notFound' in r) error(404, 'Task not found');
		if ('error' in r) return fail(400, { error: r.error });
		const back = ownPath(url.searchParams.get('back'));
		// A new Task opens on its own page, where every line saves by itself: tags, How to and Collections often come second.
		redirect(303, back ?? (editing ? '/library' : `/library/${r.id}`));
	},
	/** Keep the history, hide it from the Library and pickers. The page stays, saying so, with Undo in the band. */
	archive: ({ locals, params }) => {
		if (!setTaskArchived(locals.account!.id, params.id, true)) return fail(404, { error: 'No such Task' });
		return { archived: true };
	},
	unarchive: ({ locals, params }) => {
		setTaskArchived(locals.account!.id, params.id, false);
		return { unarchived: true };
	},
	duplicate: ({ locals, params }) => {
		const id = duplicateTask(locals.account!.id, params.id);
		if (!id) error(404, 'Task not found');
		redirect(303, `/library/${id}`);
	},
	/** Save the current fields as a Task type of one's own: a new one, or in place of one of one's own. */
	saveType: async ({ request, locals }) => {
		const parsed = savedType.safeParse(parse(await field(request, 'type')));
		if (!parsed.success) {
			const at = parsed.error.issues[0]?.path ?? [];
			const typeError =
				at.length === 4 && at[1] === 'metrics' && at[3] === 'name'
					? 'Not saved: name every field first, since a type keeps its fields by name.'
					: at.join('.') === 'type.name'
						? 'Not saved: give the type a name of 40 characters or fewer.'
						: `Not saved: ${firstError(parsed.error)}`;
			return fail(400, { typeError });
		}
		const accountId = locals.account!.id;
		const own = ownTypes(accountId);
		const { type: t, replace } = parsed.data;
		// One of your own of that name is replaced; a pack's or a plain one keeps its fields, and two never share a name.
		const to = typeSaveTarget(t.name, replace, [...own, ...PLAIN_TASK_TYPES], (k) => fixedType(k, PACKS));
		if ('error' in to) return fail(400, { typeError: `Not saved: ${to.error}` });
		const { key } = to;
		const was = own.find((x) => x.key === key) ?? null;
		const type = { ...t, key, description: fieldsSaid(t) };
		const next = [...own.filter((x) => x.key !== key), type];
		// Past the most there can be, nothing is dropped to make room: Undo could not bring it back.
		if (next.length > MOST_TYPES)
			return fail(400, {
				typeError: was
					? `Not saved: you have more than ${MOST_TYPES} Task types of your own. Remove one in Settings › Task types first.`
					: `Not saved: you have ${MOST_TYPES} Task types of your own, the most there can be. Save it in place of one, or remove one in Settings › Task types.`
			});
		saveSettings(accountId, { taskTypes: next, packs: getPacks(accountId) });
		return { typeSaved: t.name, key, was };
	},
	/** Take a saved type back: gone, or as it was before it was replaced. */
	undoType: async ({ request, locals }) => {
		const body = z.object({ key: z.string().min(1).max(60), was: taskTypeSchema.nullable() }).safeParse(parse(await field(request, 'payload')));
		if (!body.success) return fail(400, { error: 'Not a type to take back.' });
		const accountId = locals.account!.id;
		const own = ownTypes(accountId).filter((x) => x.key !== body.data.key);
		saveSettings(accountId, { taskTypes: body.data.was ? [...own, body.data.was] : own, packs: getPacks(accountId) });
		return { undone: true };
	},
	/** A hand-picked Collection, made from a Task's Collections line by its name. */
	newCollection: async ({ request, locals }) => {
		const name = (await field(request, 'name')).trim();
		if (!name) return fail(400, { error: 'Name the Collection.' });
		if (name.length > 60) return fail(400, { error: 'Keep the name to 60 characters or fewer.' });
		const id = saveCollection(locals.account!.id, null, { name, parentId: null, filter: null, taskIds: [] });
		return { id, name };
	},
	/** A new tag in the grouping picked for it, before a Task links it; one already there (any case) is used as it is spelt. */
	tagIn: async ({ request, locals }) => {
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim().slice(0, 40);
		const accountId = locals.account!.id;
		const had = listTags(accountId).find((t) => t.name.toLowerCase() === name.toLowerCase());
		if (had) return { name: had.name };
		const r = addTag(accountId, name, String(f.get('grouping') ?? ''));
		if ('error' in r) return fail(r.status, { error: r.error });
		return { name };
	},
	/** A new Library Task with only a name, made from the parts picker to go inside this one. */
	quickTask: async ({ request, locals, cookies }) => {
		const name = (await field(request, 'name')).trim();
		const r = saveTaskChecked(appActor(locals.account!.id, cookies.get('tz')), null, blankTask(name));
		if ('error' in r) return fail(400, { error: r.error });
		return { id: r.id, name: r.name };
	},
	/** Another Task's fields, whole, for Copy fields from. */
	fieldsOf: async ({ request, locals }) => {
		const f = getTaskForm(locals.account!.id, await field(request, 'id'));
		if (!f) return fail(404, { error: 'That Task is gone.' });
		// What a row is called and the countdown between two go with its fields, for a new Task that is a copy of it.
		return { name: f.name, metrics: f.metrics, restTimerEnabled: f.restTimerEnabled, rowOne: f.rowOne, rowMany: f.rowMany, betweenName: f.betweenName };
	},
	delete: ({ locals, params, cookies }) => {
		const deleted = trash(locals.account!.id, 'task', params.id, userToday(locals.account!.id, cookies.get('tz')));
		return deleted ? { deleted } : fail(404, { error: 'No such Task' });
	}
});
