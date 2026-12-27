// Day counts for the days block when it steps outside what its page loaded (src/lib/server/days.ts).
import { error } from '@sveltejs/kit';
import { isRealDate } from '#lib/engine/backfill.ts';
import { daysBetween } from '#lib/engine/dates.ts';
import { dayCounts, dayHabits } from '#lib/server/days.ts';
import type { RequestHandler } from './$types';
import { gateApi, lockedJson, unseenHabits } from '#lib/server/withhold.ts';

export const GET: RequestHandler = ({ url, locals }) => {
	if (!locals.account) error(401);
	const from = url.searchParams.get('from') ?? '', to = url.searchParams.get('to') ?? '', habit = url.searchParams.get('habit');
	if (!isRealDate(from) || !isRealDate(to) || from > to || daysBetween(from, to) > 400) error(400, 'from and to: real dates, at most 400 days apart');
	gateApi(locals, habit);
	if (habit && !dayHabits(locals.account.id).some((h) => h.id === habit)) error(404);
	return lockedJson(locals, { counts: dayCounts(locals.account.id, from, to, habit, unseenHabits(locals)) });
};
