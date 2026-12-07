import { error, json } from '@sveltejs/kit';
import { galleryItem, PACK_OF } from '#lib/gallery/index.ts';
import { getSavedTemplate } from '#lib/server/repo/saved-templates.ts';
import { missingPacks, unitsWith } from '#lib/server/packs.ts';
import { getUnits } from '#lib/server/settings.ts';
import { templateFileName } from '#lib/server/share.ts';
import type { RequestHandler } from './$types';

/** Download a template from the Gallery, to send it to someone: one you saved, or a ready-made one in the units its page shows. */
export const GET: RequestHandler = ({ locals, params }) => {
	if (!locals.account) error(401);
	const accountId = locals.account.id;
	const pack = PACK_OF[params.slug] ? missingPacks(accountId, [PACK_OF[params.slug]])[0] : undefined;
	const template = galleryItem(params.slug, pack ? unitsWith(accountId, pack.id) : getUnits(accountId))?.template ?? getSavedTemplate(accountId, params.slug)?.template;
	if (!template) error(404);
	return json(template, { headers: { 'content-disposition': `attachment; filename="${templateFileName(template.name)}"` } });
};
