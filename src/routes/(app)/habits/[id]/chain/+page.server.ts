import { error } from '@sveltejs/kit';
import { ownedHabit } from '#lib/server/owned.ts';
import { userToday } from '#lib/server/today.ts';
import { chainOf } from '#lib/server/chain.ts';
import { isGroup } from '#lib/engine/schedule.ts';
import type { ScheduleForm } from '#lib/forms.ts';
import { getSettings } from '#lib/server/settings.ts';
import { isTracker } from '#lib/engine/scoring.ts';
import type { PageServerLoad } from './$types';
import { lockable } from '#lib/server/withhold.ts';

const WEEKS = 12;

export const load: PageServerLoad = lockable(({ locals, params, cookies, url }) => {
	const h = ownedHabit(locals.account!.id, params.id);
	if (!h) error(404, 'Habit not found');
	const today = userToday(locals.account!.id, cookies.get('tz'));
	const weeks = Math.min(Math.max(Number(url.searchParams.get('weeks')) || WEEKS, 4), 104);
	const { days, summary } = chainOf(locals.account!.id, h, weeks, today);
	return {
		id: h.id,
		name: h.name,
		direction: h.direction,
		/** A group: its days come from the habits inside it, logged on the day page. */
		group: isGroup(h.schedule as ScheduleForm | null),
		weeks,
		today,
		days,
		summary,
		tracker: isTracker(h),
		limit: h.direction === 'break' && !!h.limit,
		startDate: h.startDate,
		// Past days open the day page to log or change them; slips can always be added there.
		canBackfill: h.direction === 'break' || getSettings(locals.account!.id).pastDays !== 0
	};
});
