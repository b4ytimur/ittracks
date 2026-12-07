// A habit's Stats tab without Edit: its title line, its grips, the number Today shows, and the Undo that says why it failed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { cardAdded, headlineChange, tabMore, todayChange, todayChoices } from './habit-tab';
import { undoOp } from './client';
import { makeCard } from './model';
import Page from '../../routes/(app)/habits/[id]/stats/+page.svelte';

const gym = { id: 'h1', name: 'Gym' };
const done = makeCard({ id: 'c1', title: 'Done' });
const week = makeCard({ id: 'c2', title: 'This week' });

describe('headlineChange: a tile on Today and its Undo', () => {
	it('shows a tile when Today shows the usual headline; Undo goes back to it', () => {
		expect(headlineChange(gym, null, done, 'Done')).toEqual({
			change: { op: 'headline', habit: 'h1', card: done },
			said: 'Today shows “Done” for Gym',
			undo: { op: 'headline', habit: 'h1', card: null }
		});
	});
	it('takes the place of another tile; Undo puts that one back', () => {
		const h = headlineChange(gym, week, done, 'Done');
		expect(h.change.card).toBe(done);
		expect(h.undo.card).toBe(week);
	});
	it('the tile Today shows stops showing; Undo shows it again', () => {
		expect(headlineChange(gym, done, done, 'Done')).toEqual({
			change: { op: 'headline', habit: 'h1', card: null },
			said: 'Today shows the usual number for Gym again',
			undo: { op: 'headline', habit: 'h1', card: done }
		});
	});
});

describe('headlineChange: a card drawn otherwise', () => {
	it('says Today shows it as one number', () => {
		const bars = makeCard({ id: 'c3', title: 'Pages per week', look: { chart: 'bars' } });
		expect(headlineChange(gym, null, bars, 'Pages per week').said).toBe('Today shows “Pages per week” for Gym, as one number');
	});
});

describe('todayChoices: the On Today line', () => {
	const minutes = makeCard({ id: 'week:m', title: 'Minutes this week' });
	const options = [{ key: 'week:m', label: 'Minutes this week', card: minutes }];
	const tab = [
		{ card: done, title: 'Done' },
		{ card: makeCard({ id: 'c4', title: 'Minutes this week' }), title: 'Minutes this week' }
	];
	it('offers the usual number, the numbers its fields make and its cards, each once', () => {
		const t = todayChoices(options, tab, null);
		expect(t.value).toBe('usual');
		expect(t.choices.map((c) => c.label)).toEqual(['the usual number', 'Minutes this week', 'Done']);
	});
	it('shows which one Today shows now, also one picked elsewhere', () => {
		expect(todayChoices(options, tab, minutes).value).toBe('opt:week:m');
		expect(todayChoices(options, tab, done).value).toBe('card:c1');
		const other = makeCard({ id: 'zz', title: 'Km this week' });
		const t = todayChoices(options, tab, other);
		expect(t.value).toBe('now:zz');
		expect(t.choices.at(-1)?.label).toBe('Km this week');
	});
	it('lists a tab card with a field number’s words once, as the one on, when Today shows it', () => {
		const t = todayChoices(options, tab, tab[1].card);
		expect(t.value).toBe('card:c4');
		expect(t.choices.map((c) => c.label)).toEqual(['the usual number', 'Done', 'Minutes this week']);
		expect(t.choices.find((c) => c.value === t.value)?.card).toBe(tab[1].card);
	});
	it('picking one sends it, and the usual number sends none; each Undo puts back the one before', () => {
		const t = todayChoices(options, tab, done);
		expect(todayChange(gym, done, t.choices[1])).toEqual({
			change: { op: 'headline', habit: 'h1', card: minutes },
			said: 'Today shows “Minutes this week” for Gym',
			undo: { op: 'headline', habit: 'h1', card: done }
		});
		expect(todayChange(gym, done, t.choices[0]).change.card).toBeNull();
		expect(todayChange(gym, done, t.choices[0]).said).toBe('Today shows the usual number for Gym again');
	});
});

describe('the On Today line while its row on Today has a Number of its own', () => {
	const options = [{ key: 'week:m', label: 'Minutes this week', card: makeCard({ id: 'week:m', title: 'Minutes this week' }) }];
	const tab = [{ card: done, title: 'Done' }];
	it('says the row’s number is the one Today shows, also over one picked here', () => {
		const t = todayChoices(options, tab, done, 'Streak');
		expect(t.value).toBe('row');
		expect(t.choices.find((c) => c.value === 'row')?.label).toBe('Streak, picked in its row on Today');
		expect(todayChoices(options, tab, null, 'Streak').value).toBe('row');
	});
	it('a pick here, the usual number included, is sent; its Undo puts back the row’s number too', () => {
		const t = todayChoices(options, tab, done, 'Streak');
		expect(todayChange(gym, done, t.choices[0], 'streak')).toEqual({
			change: { op: 'headline', habit: 'h1', card: null },
			said: 'Today shows the usual number for Gym again',
			undo: { op: 'headline', habit: 'h1', card: done, row: 'streak' }
		});
	});
	it('Show on Today on the card Stats has shows it, rather than stopping it', () => {
		expect(headlineChange(gym, done, done, 'Done', 'total')).toEqual({
			change: { op: 'headline', habit: 'h1', card: done },
			said: 'Today shows “Done” for Gym',
			undo: { op: 'headline', habit: 'h1', card: done, row: 'total' }
		});
	});
});

describe('tabMore: the title line ⋯', () => {
	it('has Back to the automatic cards only while the tab has its own cards', () => {
		const reset = () => {};
		expect(tabMore(true, reset)).toEqual([{ label: 'Back to the automatic cards', onselect: reset }]);
		expect(tabMore(false, reset)).toEqual([]);
	});
	it('copies the cards to a new board when it is given a way to', () => {
		const reset = () => {};
		const copy = () => {};
		expect(tabMore(false, reset, copy)).toEqual([{ label: 'Copy these cards to a new board', onselect: copy }]);
		expect(tabMore(true, reset, copy).map((w) => w.label)).toEqual(['Back to the automatic cards', 'Copy these cards to a new board']);
	});
	it('opens Insights about this habit first, when given its address', () => {
		expect(tabMore(false, () => {}, undefined, '/stats/insights?habit=h1')).toEqual([{ label: 'Insights: ask about this habit', href: '/stats/insights?habit=h1' }]);
	});
});

describe('cardAdded: the line New card posts', () => {
	it('says what was added; its Undo takes that card off where it was added', () => {
		expect(cardAdded({ habit: 'h1' }, 'c9', 'Minutes')).toEqual({ said: 'Added “Minutes”', undo: { op: 'card.delete', where: { habit: 'h1' }, id: 'c9' } });
		expect(cardAdded({ board: 'b1' }, 'c9', 'Minutes', []).undo.where).toEqual({ board: 'b1' });
	});
	it("says the server's warning instead, with the same Undo", () => {
		expect(cardAdded({ board: 'b1' }, 'c9', 'Minutes', ['Cost is switched off']).said).toBe('Cost is switched off');
	});
});

describe('undoOp: a band Undo', () => {
	afterEach(() => vi.unstubAllGlobals());
	it('is true when the change went through', async () => {
		vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true })));
		expect(await undoOp({ op: 'habit.restore' })()).toBe(true);
	});
	it('is what the server said when it was refused, for the band to show', async () => {
		vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ message: 'Its cards changed since. Nothing was undone.' }), { status: 409 }));
		expect(await undoOp({ op: 'habit.restore' })()).toBe('Its cards changed since. Nothing was undone.');
	});
});

describe('the tab', () => {
	const catalog = { habits: [{ ...gym, direction: 'build', archived: false, areaId: null, hasCost: false, logged: 3 }], tasks: [], metrics: [], tags: [], groupings: [], areas: [], identities: [] };
	const data = (customized: boolean) => ({
		habit: { ...gym, direction: 'build' },
		customized,
		items: [done, week].map((card) => ({ card, result: null, warnings: [], rangeKey: '30d' })),
		headline: null,
		catalog,
		measures: [],
		hidden: [],
		suggested: [],
		gallery: []
	});
	const html = (customized: boolean) => render(Page, { props: { data: data(customized) as never } }).body.replace(/<!--.*?-->/g, '');

	it('has no Edit: the title line with ‹ Habits, the name and New card, and a grip on every card', () => {
		const b = html(false);
		expect(b).toContain('Back to Habits');
		expect(b).toMatch(/<h1 class="page-title">Gym<\/h1>/);
		expect(b).toMatch(/<button type="button" class="primary" data-add[^>]*>New card<\/button>/);
		expect(b).not.toMatch(/radiogroup|>Edit</);
		expect(b).toMatch(/<ul[^>]*class="[^"]*\bgrips\b/);
		expect(b.match(/aria-label="Move Done|aria-label="Move This week/g)?.length).toBe(2);
	});
	it('made from its logs: the ⋯ only copies the cards to a board, and the line under the cards names the words, the ⋯ and the grip', () => {
		const b = html(false);
		expect(b).toContain('Copy these cards to a new board');
		expect(b).not.toContain('Back to the automatic cards');
		expect(b).toContain('Made from what it logs');
		expect(b).toContain('Change one in its words or its ⋯, or move one by its ⠿');
	});
	it('with its own cards: the ⋯, and no line under the cards', () => {
		const b = html(true);
		expect(b).toContain('More on Gym');
		expect(b).toContain('Your own cards');
		expect(b).not.toContain('These cards are made from');
	});
});
