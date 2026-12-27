// A page to print: the habits picked, between two dates, both in the address (?habit=…&from=…&to=…&notes=off), so the
// page stays as it was set up over a reload and as a bookmark. Without dates it is the last 30 days.
import type { PageServerLoad } from './$types';
import { isRealDate } from '#lib/engine/backfill.ts';
import { addDays } from '#lib/engine/dates.ts';
import { flatten } from '#lib/engine/tree.ts';
import { appActor } from '#lib/server/core/actor.ts';
import { loadPrint } from '#lib/server/print.ts';
import { listHabits } from '#lib/server/repo/habits.ts';
import { userToday } from '#lib/server/today.ts';
import { lockable } from '#lib/server/withhold.ts';

const DAYS = 30;

export const load: PageServerLoad = lockable(({ locals, cookies, url }) => {
	const accountId = locals.account!.id;
	const tz = cookies.get('tz');
	const today = userToday(accountId, tz);
	const dateIn = (name: string) => {
		const d = url.searchParams.get(name);
		return d && isRealDate(d) ? (d > today ? today : d) : null;
	};
	const to = dateIn('to') ?? today;
	const from = dateIn('from') ?? addDays(to, 1 - DAYS);
	const [first, last] = from > to ? [to, from] : [from, to];
	const notes = url.searchParams.get('notes') !== 'off';
	// Hidden private habits are not on paper, and not in the list to pick from.
	const locked = locals.privacy?.locked;
	const habits = flatten(listHabits(accountId, { archived: true }).filter((h) => !locked?.has(h.id)));
	const picked = new Set(url.searchParams.getAll('habit'));
	const chosen = habits.filter((h) => picked.has(h.node.id)).map((h) => h.node);
	return {
		today,
		from: first,
		to: last,
		/** Whether the address names the dates; otherwise they move along with today. */
		dated: url.searchParams.has('from') || url.searchParams.has('to'),
		notes,
		picked: chosen.map((h) => h.id),
		habits: habits.map(({ node, depth }) => ({ id: node.id, name: node.name, depth, archived: node.archived })),
		parts: loadPrint({ ...appActor(accountId, tz), hidden: locked }, chosen, { from: first, to: last, notes })
	};
});
