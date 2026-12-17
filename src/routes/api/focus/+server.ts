// What the focus timer's picker offers: today's habits whose log has a time field (progress.ts timedFor), due or done,
// with what each holds so far. A locked private habit is left out (lockedJson), as on every page.
import { error } from '@sveltejs/kit';
import { loadToday, userToday } from '#lib/server/today.ts';
import { lockedJson } from '#lib/server/withhold.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, cookies }) => {
	if (!locals.account) error(401);
	const today = userToday(locals.account.id, cookies.get('tz'));
	const habits = loadToday(locals.account.id, today)
		.build.filter((b) => b.timed && b.occurrence && (b.occurrence.status === 'due' || b.occurrence.status === 'done'))
		.map((b) => ({ habitId: b.habitId, name: b.name, occurrence: b.occurrence!.id, date: today, ...b.timed! }));
	return lockedJson(locals, { habits });
};
