import { boardsOf, boardsWithout, catalogFor, itemsFor, statsContext } from '#lib/server/stats.ts';
import { getPacks, getViews } from '#lib/server/settings.ts';
import { boardOffers, galleryCards, suggestedCards } from '#lib/stats/auto.ts';
import type { PageServerLoad } from './$types';
import { lockable } from '#lib/server/withhold.ts';

export const load: PageServerLoad = lockable(({ locals, cookies, url }) => {
	const accountId = locals.account!.id;
	const locked = locals.privacy?.locked;
	const { P, today } = statsContext(accountId, cookies.get('tz'), locked);
	const s = boardsWithout(accountId, boardsOf(accountId, P), P, locked);
	const hidden = getViews(accountId).hidden;
	const wanted = url.searchParams.get('board');
	const board =
		s.boards.find((b) => b.id === wanted) ??
		(s.open !== 'last' ? s.boards.find((b) => b.id === s.open) : undefined) ??
		s.boards.find((b) => b.id === s.last) ??
		s.boards[0] ??
		null;
	const catalog = catalogFor(accountId, P);
	return {
		today,
		boards: s.boards.map((b) => ({ id: b.id, name: b.name, cards: b.cards.length, template: b.template })),
		board,
		items: board ? itemsFor(board.cards, P, { catalog, stats: s, hidden, today, board }) : [],
		catalog,
		measures: s.measures,
		hidden,
		open: s.open,
		suggested: suggestedCards(P),
		gallery: galleryCards(P),
		// Every board template: yours first, then the plain ones a pack replaced and those of packs you haven't taken.
		templates: boardOffers(getPacks(accountId)),
		logged: P.logs.length + P.ds.occurrences.filter((o) => o.status !== 'due').length + P.ds.slips.length
	};
});
