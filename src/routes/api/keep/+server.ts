// The pages this device should keep, to go on with while it can't reach the server (server/keeping.ts). The service worker asks.
import { error } from '@sveltejs/kit';
import type { KeepList } from '#lib/keeping.ts';
import { dataStands } from '#lib/server/db/unchanged.ts';
import { pagesToKeep } from '#lib/server/keeping.ts';
import { getSettings } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { lockedJson } from '#lib/server/withhold.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, cookies }) => {
	if (!locals.account) error(401);
	const id = locals.account.id;
	const pages = pagesToKeep(id, userToday(id, cookies.get('tz')), locals.privacy?.locked);
	const list: KeepList = { stands: dataStands(), dayStart: getSettings(id).dayStart ?? '00:00', pages };
	return lockedJson(locals, list, { headers: { 'cache-control': 'no-store' } });
};
