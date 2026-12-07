// A habit's Stats tab: the number Today shows from one of its tiles, the title line's ⋯, and the line a new card posts
// (its New card works as on a board, so CardGrid posts that line on both).
import type { StatCard } from './model';
import type { StatKey } from '#lib/views.ts';

/** The Undo of a pick here: the number picked before, and the Number its row on Today had, which the pick took off. */
const undoPick = (habit: string, now: StatCard | null, row: StatKey | null) => ({ op: 'headline', habit, card: now, ...(row ? { row } : {}) });

/**
 * Show a card on Today, or stop showing the one it shows: what to send, what the band says, and the Undo that puts back
 * the one before. While its row on Today has a Number of its own (`row`), that one shows, so the card is shown, not stopped.
 */
export function headlineChange(habit: { id: string; name: string }, now: StatCard | null, card: StatCard, title: string, row: StatKey | null = null) {
	const off = !row && now?.id === card.id;
	return {
		change: { op: 'headline', habit: habit.id, card: off ? null : card },
		said: off ? `Today shows the usual number for ${habit.name} again` : `Today shows “${title}” for ${habit.name}${card.look.chart === 'tile' ? '' : ', as one number'}`,
		undo: undoPick(habit.id, now, row)
	};
}

/** One choice of the On Today line: the usual number, a number made from the habit's fields, or a card on the tab. */
export interface TodayChoice {
	value: string;
	label: string;
	card: StatCard | null;
}

/** What the On Today line offers and which one is on: the usual number, the numbers its fields make (headlineOptions),
 *  and the tab's cards that can be one number. A number picked elsewhere (by an assistant) is listed as it is. A Number
 *  picked in its row on Today (`row`, in words: "Streak") shows instead of any picked here, so it is the one on. */
export function todayChoices(
	options: { key: string; label: string; card: StatCard }[],
	cards: { card: StatCard; title: string }[],
	now: StatCard | null,
	row: string | null = null
): { choices: TodayChoice[]; value: string } {
	const listed = choicesFor(options, cards, now);
	if (!row) return listed;
	return { choices: [...listed.choices, { value: 'row', label: `${row}, picked in its row on Today`, card: null }], value: 'row' };
}

function choicesFor(options: { key: string; label: string; card: StatCard }[], cards: { card: StatCard; title: string }[], now: StatCard | null): { choices: TodayChoice[]; value: string } {
	const usual: TodayChoice = { value: 'usual', label: 'the usual number', card: null };
	// A tab card with the words of a field's number is that number again, so it is left out; unless it is the one Today
	// shows, when the field's number goes instead. Each is listed once, and Today's is the one on.
	const shown = now && !options.some((o) => o.card.id === now.id) ? cards.find((c) => c.card.id === now.id) : undefined;
	const fromFields = options.filter((o) => !shown || o.label.toLowerCase() !== shown.title.toLowerCase()).map((o) => ({ value: `opt:${o.key}`, label: o.label, card: o.card }));
	const labels = new Set(fromFields.map((o) => o.label.toLowerCase()));
	const fromTab = cards.filter((c) => c === shown || !labels.has(c.title.toLowerCase())).map((c) => ({ value: `card:${c.card.id}`, label: c.title, card: c.card }));
	const choices = [usual, ...fromFields, ...fromTab];
	if (!now) return { choices, value: 'usual' };
	const on = choices.find((c) => c.card?.id === now.id);
	if (on) return { choices, value: on.value };
	return { choices: [...choices, { value: `now:${now.id}`, label: now.title || 'its own number', card: now }], value: `now:${now.id}` };
}

/** Picking on the On Today line: what to send, what the band says, and the Undo that puts back the one before, and the
 *  Number its row on Today had (`row`), which any pick here takes off. */
export function todayChange(habit: { id: string; name: string }, now: StatCard | null, pick: TodayChoice, row: StatKey | null = null) {
	return {
		change: { op: 'headline', habit: habit.id, card: pick.card },
		said: pick.card ? `Today shows “${pick.label}” for ${habit.name}` : `Today shows the usual number for ${habit.name} again`,
		undo: undoPick(habit.id, now, row)
	};
}

/** The title line's ⋯: Insights about this habit, Back to the automatic cards, only while the tab has cards of its own
 *  (with none, it would do nothing), and a board made of these cards when there are any. */
export const tabMore = (customized: boolean, reset: () => void, copy?: () => void, insights?: string): { label: string; onselect?: () => void; href?: string }[] => [
	...(insights ? [{ label: 'Insights: ask about this habit', href: insights }] : []),
	...(customized ? [{ label: 'Back to the automatic cards', onselect: reset }] : []),
	...(copy ? [{ label: 'Copy these cards to a new board', onselect: copy }] : [])
];

/** A card added from New card: the band says so (or the server's warning instead), and its Undo takes the card off again. */
export const cardAdded = (where: { board: string } | { habit: string }, id: string, title: string, warnings: string[] = []) => ({
	said: warnings[0] ?? `Added “${title}”`,
	undo: { op: 'card.delete', where, id }
});
