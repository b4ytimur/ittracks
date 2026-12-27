// What the focus timer's picker offers: today's habits whose log has a time field (progress.ts timedFor), due or done,
// with what each holds so far, today's focus time (`focus`) and all the timer counted today (`total`). `?date=` asks for another day's, for Give it to… on focus time
// kept then; `?from=` (ms) says which day a moment falls on (`began`), for a round that may have begun before the day
// changed. A locked private habit is left out (lockedJson), as on every page.
import { error } from '@sveltejs/kit';
import { userToday } from '#lib/server/today.ts';
import { dayOf, focusMinutes, timedOn } from '#lib/server/focus-time.ts';
import { focusTotal } from '#lib/server/focus-log.ts';
import { isRealDate } from '#lib/engine/backfill.ts';
import { lockedJson, unseenHabits } from '#lib/server/withhold.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, cookies, url }) => {
	if (!locals.account) error(401);
	const today = userToday(locals.account.id, cookies.get('tz'));
	const asked = url.searchParams.get('date');
	const date = asked && isRealDate(asked) && asked <= today ? asked : today;
	const from = Number(url.searchParams.get('from'));
	const began = Number.isFinite(from) && from > 0 && from < 8.64e15 ? dayOf(locals.account.id, from, cookies.get('tz')) : undefined;
	const { id } = locals.account;
	return lockedJson(locals, { date, began, habits: timedOn(id, date, today), focus: focusMinutes(id, date), total: focusTotal(id, date, unseenHabits(locals)) });
};
