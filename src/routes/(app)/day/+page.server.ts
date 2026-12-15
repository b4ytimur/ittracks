import { redirect } from '@sveltejs/kit';
import { addDays } from '#lib/engine/dates.ts';
import { userToday } from '#lib/server/today.ts';
import type { PageServerLoad } from './$types';
import { lockable } from '#lib/server/withhold.ts';

/** "Log a past day" starts at yesterday, on Today. */
export const load: PageServerLoad = lockable(({ locals, cookies }) => {
	redirect(303, `/?day=${addDays(userToday(locals.account!.id, cookies.get('tz')), -1)}`);
});
