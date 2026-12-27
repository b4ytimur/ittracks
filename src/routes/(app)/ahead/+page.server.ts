// Look ahead: what is due in the next two weeks, or (?day=) on one day still to come. Only looked at.
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { AHEAD_DAYS, aheadHref } from '#lib/ahead/ahead.ts';
import { isRealDate } from '#lib/engine/backfill.ts';
import { daysBetween } from '#lib/engine/dates.ts';
import { loadAhead } from '#lib/server/ahead.ts';
import { getViews } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { lockable } from '#lib/server/withhold.ts';
import { isHidden } from '#lib/views.ts';

export const load: PageServerLoad = lockable(({ locals, cookies, url }) => {
	const accountId = locals.account!.id;
	const today = userToday(accountId, cookies.get('tz'));
	const day = url.searchParams.get('day');
	// Today and the days before it are Today's; a day further off than it looks is the list's end.
	if (day !== null && isRealDate(day) && day <= today) redirect(303, day === today ? '/' : `/?day=${day}`);
	if (day !== null && (!isRealDate(day) || !aheadHref(day, today))) redirect(303, '/ahead');
	const ahead = loadAhead(accountId, today, day ? daysBetween(today, day) : AHEAD_DAYS, { without: locals.privacy?.locked, todos: !isHidden(getViews(accountId), 'todos') });
	return { today, day, ...ahead, days: day ? ahead.days.slice(-1) : ahead.days };
});
