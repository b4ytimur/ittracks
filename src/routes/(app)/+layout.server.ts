import { redirect } from '@sveltejs/kit';
import { accountCount } from '#lib/server/auth.ts';
import { getGroupings, getKinds, getSettings, tagGroups } from '#lib/server/settings.ts';
import { BAND_COOKIE, readFace } from '#lib/echo.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, cookies }) => {
	if (!locals.account) redirect(303, accountCount() === 0 ? '/setup' : '/login');
	// A quick-log link opened with a key shows its answer without the app around it.
	const id = locals.account.id;
	// Hints and examples on every page: which hints are done with (src/lib/hints.ts), this visit's turn, and whether its
	// hints are quiet (a reload after a Got it). The band a reload brings back, so it is drawn from the first paint.
	return {
		account: locals.account,
		linkOnly: locals.actor?.source === 'link',
		units: getKinds(id),
		groupings: getGroupings(id),
		tagGroups: tagGroups(id),
		hints: getSettings(id).hints ?? [],
		turn: locals.turn ?? 0,
		quiet: locals.quiet ?? false,
		band: readFace(cookies.get(BAND_COOKIE), id, Date.now())
	};
};
