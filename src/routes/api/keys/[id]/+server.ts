// When a key was last used, for the settings page to see an assistant connect. Only the signed-in owner.
import { error, json } from '@sveltejs/kit';
import { keyUsedAt } from '#lib/server/core/tokens.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, locals }) => {
	if (!locals.account) error(401);
	const at = keyUsedAt(locals.account.id, params.id);
	if (at === undefined) error(404, 'That key is gone.');
	return json({ lastUsedAt: at?.toISOString() ?? null }, { headers: { 'cache-control': 'no-store' } });
};
