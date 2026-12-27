// A Stats change a page sent while private habits are hidden. The page was shown Stats without what is theirs (statsWithout),
// so a place or an order it sends counts only what it was shown, and it can't have meant to take away what it wasn't.
import { error } from '@sveltejs/kit';
import { getStats, statsWithout } from './stats';
import type { StatsChange } from './stats-change';
import { gateApi, putBackIn } from './withhold';

type Row = { id: string };
const ids = (rows: readonly Row[]) => rows.map((r) => r.id);
/** A place among the rows shown, as the place among them all. */
const placeIn = (all: readonly Row[], shown: readonly Row[], index: number) => (shown[index] ? all.findIndex((r) => r.id === shown[index].id) : all.length);
/** The order a page put its rows in, with the others where they were among them. */
const orderIn = (all: readonly Row[], shown: readonly Row[], sent: readonly string[]) => {
	const here = new Set(ids(shown));
	return putBackIn(ids(all), sent, (id) => !here.has(id));
};

const FIRST = 'show your private habits first.';

/** The change for all of Stats. Refused where it is about something kept back, or would take away what its Undo couldn't bring back. */
export function keptStats(locals: App.Locals, b: StatsChange): StatsChange {
	const habit = 'habit' in b ? b.habit : 'where' in b && 'habit' in b.where ? b.where.habit : null;
	gateApi(locals, habit);
	const locked = locals.privacy?.locked;
	if (!locked?.size) return b;
	const accountId = locals.account!.id;
	const all = getStats(accountId);
	const shown = statsWithout(accountId, all, locked);
	const hidden = (id: string) => all.boards.some((x) => x.id === id) && !shown.boards.some((x) => x.id === id);
	const board = b.op.startsWith('board.') && 'id' in b ? b.id : b.op === 'open' ? b.value : b.op === 'last' ? b.id : 'where' in b && 'board' in b.where ? b.where.board : null;
	if (board && hidden(board)) error(403, `This board is about something private: ${FIRST}`);

	/** The cards there, all of them and those shown. A habit's Stats tab that was never changed has none of its own. */
	const cards = (s: typeof all) => (board ? s.boards.find((x) => x.id === board)?.cards : habit ? s.habitCards[habit] : undefined) ?? [];
	const lost = cards(all).length > cards(shown).length;
	switch (b.op) {
		case 'board.delete':
			if (lost) error(403, `This board has a card that is kept back while private habits are hidden: ${FIRST}`);
			return b;
		case 'card.delete':
			// A board with nothing left but what is kept back would be kept back too, and its Undo with it.
			if (board && lost && cards(shown).every((c) => c.id === b.id)) error(403, `What is left on this board is kept back while private habits are hidden: ${FIRST}`);
			return b;
		case 'habit.reset':
			if (lost) error(403, `This tab has a card that is kept back while private habits are hidden: ${FIRST}`);
			return b;
		case 'headline':
			if (all.headlines[b.habit] && !shown.headlines[b.habit]) error(403, `Its number on Today is about something private: ${FIRST}`);
			return b;
		case 'board.order':
			return { ...b, ids: orderIn(all.boards, shown.boards, b.ids) };
		case 'board.move': {
			const order = ids(shown.boards);
			const [i, j] = [order.indexOf(b.id), order.indexOf(b.id) + b.dir];
			if (i >= 0 && order[j]) [order[i], order[j]] = [order[j], order[i]];
			return { op: 'board.order', ids: orderIn(all.boards, shown.boards, order) };
		}
		case 'board.restore':
			return { ...b, index: placeIn(all.boards, shown.boards, b.index) };
		case 'card.order':
			return lost ? { ...b, ids: orderIn(cards(all), cards(shown), b.ids) } : b;
		case 'card.save':
			return lost && b.index !== undefined ? { ...b, index: placeIn(cards(all), cards(shown), b.index) } : b;
		default:
			return b;
	}
}
