import { error, json } from '@sveltejs/kit';
import { keepShared, shareField, sharedFile, shareFile, templateFileName } from '#lib/server/share.ts';
import type { RequestHandler } from './$types';
import { gateApi, planOf, seenOf, withhold } from '#lib/server/withhold.ts';

const download = (locals: App.Locals, file: unknown, name: string) =>
	json(withhold(planOf(locals), file), { headers: { 'content-disposition': `attachment; filename="${templateFileName(name)}"` } });

/**
 * Download a Habit as a template file: everything it needs to work on another server,
 * including the habits inside it, the Library Tasks its auto-filled Slots pick from and its
 * Areas by name.
 */
export const GET: RequestHandler = ({ locals, params }) => {
	if (!locals.account) error(401);
	gateApi(locals, params.id);
	const file = shareFile(locals.account.id, params.id, seenOf(locals));
	if (!file) error(404);
	return download(locals, file, file.habit.name);
};

/** The Share page: the same file, with a description, gallery details and questions. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.account) error(401);
	gateApi(locals, params.id);
	const r = sharedFile(locals.account.id, params.id, shareField(await request.formData()), seenOf(locals));
	if ('error' in r) error(r.status, r.error);
	// Its name, description and questions are kept, so the next version starts from them.
	keepShared(locals.account.id, params.id, r.form, seenOf(locals));
	return download(locals, r.file, r.file.name);
};
