import { error, json } from '@sveltejs/kit';
import { galleryItem, PACK_OF } from '#lib/gallery/index.ts';
import { getSavedTemplate } from '#lib/server/repo/saved-templates.ts';
import { missingPacks, unitsWith } from '#lib/server/packs.ts';
import { getUnits } from '#lib/server/settings.ts';
import { templateFileName } from '#lib/server/share.ts';
import type { RequestHandler } from './$types';
import { names, planOf } from '#lib/server/withhold.ts';

/** Download a template from the Gallery, to send it to someone: one you saved, or a ready-made one in the units its page shows. */
export const GET: RequestHandler = ({ locals, params }) => {
	if (!locals.account) error(401);
	const accountId = locals.account.id;
	const pack = PACK_OF[params.slug] ? missingPacks(accountId, [PACK_OF[params.slug]])[0] : undefined;
	const own = getSavedTemplate(accountId, params.slug)?.template;
	const template = galleryItem(params.slug, pack ? unitsWith(accountId, pack.id) : getUnits(accountId))?.template ?? own;
	if (!template) error(404);
	if (template === own && names(planOf(locals), own)) error(403, 'This template names a private habit: show your private habits first.');
	return json(template, { headers: { 'content-disposition': `attachment; filename="${templateFileName(template.name)}"` } });
};
