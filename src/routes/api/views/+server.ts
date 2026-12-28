// The app's view changes. The change itself is src/lib/server/views.ts, shared with setup.
import { error } from '@sveltejs/kit';
import { ActionError } from '#lib/server/core/actor.ts';
import { listIdentities } from '#lib/server/repo/identities.ts';
import { changeViews } from '#lib/server/views.ts';
import { identityIdIn, identityNames } from '#lib/views.ts';
import type { RequestHandler } from './$types';
import { lockedJson } from '#lib/server/withhold.ts';
import { keptViews, shownViews } from '#lib/server/shown-views.ts';

type Identities = ReturnType<typeof listIdentities>;

/**
 * A deleted view put back comes as the page had it, its identity said by the sentence: it is kept by the identity's id
 * again, so a view an assistant made filters by the id as before.
 */
function asKept(raw: unknown, ids: Identities): unknown {
	const b = raw as { op?: unknown; view?: { state?: unknown } } | null;
	if (!b || b.op !== 'undelete' || !b.view?.state || typeof b.view.state !== 'object') return raw;
	return { ...b, view: { ...b.view, state: identityIdIn(b.view.state as { identity?: unknown }, ids) } };
}

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.account) error(401);
	const raw = await request.json().catch(() => null);
	try {
		const ids = listIdentities(locals.account.id);
		const r = changeViews(locals.account.id, keptViews(locals, asKept(raw, ids)));
		// The pages read identities by their sentence, as their loads hand them over: a view an assistant made keeps the id.
		// The views before a layout switch go back as they are kept, ids too: the page only sends them back for its Undo,
		// which then puts back exactly what was there.
		return lockedJson(locals, { ok: true, ...r, views: identityNames(shownViews(locals, r.views), ids), ...(r.previous ? { previous: shownViews(locals, r.previous) } : {}) });
	} catch (e) {
		if (e instanceof ActionError) error(400, e.message);
		throw e;
	}
};
