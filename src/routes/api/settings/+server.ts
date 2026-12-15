// Change one line of the settings.
import { error } from '@sveltejs/kit';
import { patchSettings } from '#lib/server/settings-patch.ts';
import type { RequestHandler } from './$types';
import { lockedJson } from '#lib/server/withhold.ts';

export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.account) error(401);
	const r = patchSettings(locals.account.id, await request.json().catch(() => null));
	if ('error' in r) return lockedJson(locals, r, { status: 400 });
	if ('moved' in r) return lockedJson(locals, { error: 'This changed on another device, and is shown as it is there now.', ...r }, { status: 409 });
	return lockedJson(locals, r);
};
