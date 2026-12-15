// A new Library Task with only a name, made where it is needed (the log's pickers). It is saved as the Library saves
// one. The pick it is made for has its own Undo; the Task stays in the Library, to archive or delete there.
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { appActor } from '#lib/server/core/actor.ts';
import { saveTaskChecked } from '#lib/server/core/save.ts';
import { blankTask } from '#lib/server/repo/tasks.ts';
import type { RequestHandler } from './$types';
import { lockedJson } from '#lib/server/withhold.ts';

const body = z.object({ name: z.string() });

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	if (!locals.account) error(401);
	const p = body.safeParse(await request.json().catch(() => null));
	if (!p.success) error(400, 'Not a Task to add');
	const name = p.data.name.trim();
	if (!name) return lockedJson(locals, { error: 'Name the Task first.' }, { status: 400 });
	const r = saveTaskChecked(appActor(locals.account.id, cookies.get('tz')), null, blankTask(name));
	if ('error' in r) return lockedJson(locals, { error: r.error }, { status: 400 });
	return lockedJson(locals, { id: r.id, name: r.name }, { status: 201 });
};
