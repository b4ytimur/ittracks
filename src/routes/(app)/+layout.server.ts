import { redirect } from '@sveltejs/kit';
import { accountCount } from '#lib/server/auth.ts';
import { getGroupings, getKinds, getSettings, tagGroups } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	if (!locals.account) redirect(303, accountCount() === 0 ? '/setup' : '/login');
	// A quick-log link opened with a key shows its answer without the app around it.
	const id = locals.account.id;
	// Hints and examples on every page: which hints are done with (src/lib/hints.ts), and this visit's turn.
	return { account: locals.account, linkOnly: locals.actor?.source === 'link', units: getKinds(id), groupings: getGroupings(id), tagGroups: tagGroups(id), hints: getSettings(id).hints ?? [], turn: locals.turn ?? 0 };
};
