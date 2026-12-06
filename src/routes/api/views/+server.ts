// The app's view changes. The change itself is src/lib/server/views.ts, shared with setup.
import { error, json } from '@sveltejs/kit';
import { ActionError } from '#lib/server/core/actor.ts';
import { listIdentities } from '#lib/server/repo/identities.ts';
import { changeViews } from '#lib/server/views.ts';
import { identityNames } from '#lib/views.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.account) error(401);
	const raw = await request.json().catch(() => null);
	try {
		const r = changeViews(locals.account.id, raw);
		// The pages read identities by their sentence, as their loads hand them over: a view an assistant made keeps the id.
		const ids = listIdentities(locals.account.id);
		return json({ ok: true, ...r, views: identityNames(r.views, ids), ...(r.previous ? { previous: identityNames(r.previous, ids) } : {}) });
	} catch (e) {
		if (e instanceof ActionError) error(400, e.message);
		throw e;
	}
};
