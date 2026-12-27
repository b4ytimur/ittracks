import { error } from '@sveltejs/kit';
import { ownedHabit } from '#lib/server/owned.ts';
import { catalogFor, getStats, itemsFor, statsContext, statsWithout } from '#lib/server/stats.ts';
import { getViews } from '#lib/server/settings.ts';
import { galleryCards, habitCards, headlineOptions, suggestedCards, taskCards, habitTasks } from '#lib/stats/auto.ts';
import type { PageServerLoad } from './$types';
import { lockable } from '#lib/server/withhold.ts';

export const load: PageServerLoad = lockable(({ locals, params, cookies }) => {
	const accountId = locals.account!.id;
	const owned = ownedHabit(accountId, params.id);
	if (!owned) error(404, 'Habit not found');
	const { P, today } = statsContext(accountId, cookies.get('tz'), locals.privacy?.locked);
	const h = P.habits.get(owned.id)!;
	const s = statsWithout(accountId, getStats(accountId), locals.privacy?.locked);
	const custom = s.habitCards[h.id];
	const cards = custom ?? habitCards(P, h);
	const views = getViews(accountId);
	const hidden = views.hidden;
	const catalog = catalogFor(accountId, P);
	const only = { habits: [h.id] };
	return {
		today,
		habit: { id: h.id, name: h.name, direction: h.direction },
		customized: !!custom,
		items: itemsFor(cards, P, { catalog, stats: s, hidden, today, board: { range: '30d', filter: { areas: [], tags: [], habit: h.id, identity: null, direction: 'all' } } }),
		headline: s.headlines[h.id] ?? null,
		// The Number picked in its row on Today: it shows instead, until a number is picked here.
		row: views.today.headlineFor[h.id] ?? null,
		// The numbers its fields make, for the On Today line beside the cards.
		todayOptions: headlineOptions(P, h).map(({ key, label, card }) => ({ key, label, card })),
		catalog,
		measures: s.measures,
		hidden,
		// Cards for this habit first, then the gallery narrowed to it.
		suggested: [
			...suggestedCards(P).filter((g) => g.habitId === h.id),
			...habitTasks(P, h.id).map((t) => ({ group: t.name, cards: taskCards(P, t, { habitId: h.id }) }))
		],
		gallery: galleryCards(P, h).map((g) => ({ ...g, cards: g.cards.map((c) => ({ ...c, filter: { ...c.filter, ...only } })) }))
	};
});
