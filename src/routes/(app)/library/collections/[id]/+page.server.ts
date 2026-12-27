import { error, fail, redirect } from '@sveltejs/kit';
import { TransactionRollbackError } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '#lib/server/db/index.ts';
import { listTagNames, listTasks } from '#lib/server/repo/tasks.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import { deleteCollection, listCollections, restoreCollection, saveCollection, type CollectionRow } from '#lib/server/repo/collections.ts';
import { firstError } from '#lib/forms.ts';
import { draftOf, NAME_MAX, picksAfter, problemOf, type CollectionDraft } from './rules';
import type { Actions, PageServerLoad } from './$types';
import { keepWithheld, lockable, lockActions, lockedNow, seenRows, seenTags } from '#lib/server/withhold.ts';

export const load: PageServerLoad = lockable(({ locals, params, url }) => {
	const accountId = locals.account!.id;
	const all = listCollections(accountId);
	const isNew = params.id === 'new';
	const c = isNew ? null : all.find((x) => x.id === params.id);
	if (!isNew && !c) error(404, 'Collection not found');
	const tasks = listTasks(accountId);
	const areas = listAreas(accountId);
	// A new one can start from the Library's filter: ?tags=a,b&area=…&text=… makes it smart with those rules.
	const q = url.searchParams;
	const asked = isNew && (q.get('tags') || q.get('area') || q.get('text'));
	const filter = asked
		? {
				tags: (q.get('tags') ?? '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 50),
				areaId: areas.some((a) => a.id === q.get('area')) ? q.get('area') : null,
				text: (q.get('text') ?? '').trim().slice(0, 120)
			}
		: null;
	return {
		isNew,
		collection: c ?? { id: '', name: '', parentId: null, filter, taskIds: [] },
		hasChildren: !!c && all.some((x) => x.parentId === c.id),
		parents: all.filter((x) => !x.parentId && x.id !== c?.id).map(({ id, name }) => ({ id, name })),
		tasks: tasks.map(({ id, name, tags, areaId }) => ({ id, name, tags, areaId })),
		tags: seenTags(locals, listTagNames(accountId)),
		areas
	};
});

const fields = {
	name: z.string().trim().min(1, 'Name the Collection first.').max(NAME_MAX, `Keep the name to ${NAME_MAX} characters or fewer.`),
	parentId: z.string().uuid().nullable(),
	smart: z.boolean(),
	filter: z.object({ tags: z.array(z.string().trim().min(1).max(40)).max(50), areaId: z.string().uuid().nullable(), text: z.string().max(120) }),
	taskIds: z.array(z.string().uuid()).max(2000)
};
const input = z.object(fields);
/**
 * One line's change: only the keys it sends are checked, so a name kept from before the limit still saves the rest.
 * `was`: the picked Tasks as the page had them, so one picked elsewhere since is kept.
 */
const change = z.object({ set: z.object(fields).partial(), was: z.object({ smart: fields.smart, taskIds: fields.taskIds }).partial().default({}) });

const read = async (request: Request): Promise<unknown> => {
	try {
		return JSON.parse(String((await request.formData()).get('payload')));
	} catch {
		return null;
	}
};

type Stored = { id: string } | { error: string; status: 400 | 404 };

/**
 * Save it as `store` does, unless only Tasks kept from this page would be in it then: it would be kept from the page too,
 * and the way back with it.
 */
function storeSeen(locals: App.Locals, id: string | null, f: CollectionDraft, named = true): Stored {
	try {
		return db.transaction((tx) => {
			const r = store(locals.account!.id, id, f, named);
			if ('id' in r && lockedNow(locals, r.id)) tx.rollback();
			return r;
		});
	} catch (e) {
		if (e instanceof TransactionRollbackError) return { error: 'Only something private would be in it. Show your private habits first.', status: 400 };
		throw e;
	}
}

/** Save a whole Collection, new or not; the error says what to do, or the id. `named`: its name is checked too. */
function store(accountId: string, id: string | null, f: CollectionDraft, named = true): Stored {
	const problem = problemOf(named ? f : { ...f, name: 'kept' });
	if (problem) return { error: problem, status: 400 };
	const saved = saveCollection(accountId, id, {
		name: f.name.trim(),
		parentId: f.parentId,
		filter: f.smart ? { ...f.filter, text: f.filter.text.trim() } : null,
		taskIds: f.taskIds
	});
	return saved ? { id: saved } : { error: 'That Collection is gone.', status: 404 };
}

/** Whether a Task kept from this page is picked for it: an Undo puts back only what the page was told of, so it would be lost. */
const holdsWithheld = (locals: App.Locals, c: CollectionRow) => seenRows(locals, c.taskIds.map((id) => ({ id }))).length < c.taskIds.length;
const WITHHELD = 'Something in it is kept back while private habits are hidden. Show them first.';

export const actions: Actions = lockActions({
	/** A new Collection, or a whole one saved at once where the page has no script. */
	save: async ({ request, locals, params }) => {
		const json = await read(request);
		const p = input.safeParse(json);
		if (!p.success) return fail(400, { error: firstError(p.error), payload: json as CollectionDraft | null });
		const r = storeSeen(locals, params.id === 'new' ? null : params.id, p.data);
		if ('error' in r) return fail(r.status, { error: r.error, payload: p.data });
		redirect(303, `/library?collection=${r.id}`);
	},
	/** One line of a saved Collection; it says the Collection as saved. */
	patch: async ({ request, locals, params }) => {
		const p = change.safeParse(await read(request));
		if (!p.success) return fail(400, { error: firstError(p.error) });
		const accountId = locals.account!.id;
		const now = listCollections(accountId).find((c) => c.id === params.id);
		if (!now) return fail(404, { error: 'That Collection is gone.' });
		const { set, was } = p.data;
		const merged = { ...draftOf(now), ...set };
		// A smart one holds no picks: the page's go whole then.
		if (set.taskIds && was.taskIds && !now.filter) merged.taskIds = picksAfter(now.taskIds, was.smart ? [] : was.taskIds, set.taskIds);
		if (merged.smart && !now.filter && holdsWithheld(locals, now)) return fail(400, { error: WITHHELD });
		// The page never saw a Task only private habits use, so it can't have taken it out.
		merged.taskIds = keepWithheld(locals, now.taskIds, merged.taskIds);
		// The name already there is checked only when it changes.
		const r = storeSeen(locals, params.id, merged, 'name' in set);
		if ('error' in r) return fail(r.status, { error: r.error });
		const after = listCollections(accountId).find((c) => c.id === params.id)!;
		return { collection: draftOf(after) };
	},
	/** Delete it at once; what it was comes back, for Undo. Its Tasks stay, and Collections inside it move to the top. */
	delete: ({ locals, params }) => {
		const accountId = locals.account!.id;
		const all = listCollections(accountId);
		const c = all.find((x) => x.id === params.id);
		if (!c) return fail(404, { error: 'That Collection is already gone.' });
		if (holdsWithheld(locals, c)) return fail(400, { error: WITHHELD });
		const children = all.filter((x) => x.parentId === c.id).map((x) => x.id);
		deleteCollection(accountId, c.id);
		return { deleted: c, children };
	},
	/** Put a deleted Collection back, as Delete returned it. */
	restore: async ({ request, locals }) => {
		const body = z
			.object({
				deleted: z.object({ id: z.string().uuid(), name: z.string().min(1).max(200), parentId: z.string().uuid().nullable(), filter: input.shape.filter.nullable(), taskIds: z.array(z.string().uuid()).max(5000) }),
				children: z.array(z.string().uuid()).max(500)
			})
			.safeParse(await read(request));
		if (!body.success) return fail(400, { error: 'Not a Collection to put back.' });
		restoreCollection(locals.account!.id, body.data.deleted as CollectionRow, body.data.children);
		return { restored: body.data.deleted.id };
	}
});
