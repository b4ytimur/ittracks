<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { showToast } from '#lib/toast.svelte.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { statsOp, undoOp } from '#lib/stats/client.ts';
	import { headlineChange, tabMore, todayChange, todayChoices, type TodayChoice } from '#lib/stats/habit-tab.ts';
	import { chartsOf } from '#lib/stats/sentence.ts';
	import { autoTitle } from '#lib/stats/catalog.ts';
	import { keepFocus } from '#lib/ui/focus.ts';
	import { MAX_BOARDS, newId, type StatCard } from '#lib/stats/model.ts';
	import { STATS } from '#lib/views.ts';
	import { readPhone } from '#lib/wide.ts';
	import CardGrid from '#lib/stats/ui/CardGrid.svelte';
	import TodayNumber from '#lib/stats/ui/TodayNumber.svelte';
	import Hint from '#lib/ui/Hint.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import RecordTabs from '#lib/detail/RecordTabs.svelte';

	let { data } = $props();
	// No Edit: a card's words, chart and size change where they stand and its grip moves it, as on a board.
	let adding = $state(false);
	/** On a phone the cards are moved in a state of their own, entered from the ⋯. */
	const phone = readPhone();
	let arranging = $state(false);

	async function op(body: Record<string, unknown>, done: string, undo: () => unknown) {
		try {
			await statsOp(body);
			await refreshAll();
			showToast(done, undo);
			return true;
		} catch (e) {
			showToast((e as Error).message);
			return false;
		}
	}
	/** Back to the automatic cards; its Undo puts these cards, and the number Today showed from one, back. */
	async function reset() {
		const back = { op: 'habit.restore', habit: data.habit.id, cards: data.items.map((i) => i.card), headline: data.headline };
		await op({ op: 'habit.reset', habit: data.habit.id }, 'Back to the automatic cards', undoOp(back));
		// The ⋯ goes with the cards of its own: focus that fell to the page goes to New card beside it.
		void keepFocus('.titlebar [data-add]');
	}
	/** A board on Stats made of these cards, after the others; its Undo takes the board away. */
	async function copyToBoard() {
		const id = newId();
		const name = data.habit.name.slice(0, 40);
		const board = { id, name, cards: data.items.map((i) => i.card), range: '30d', filter: { areas: [], tags: [], habit: null, identity: null, direction: 'all' }, template: null };
		await op({ op: 'board.restore', board, index: MAX_BOARDS, open: false }, `Copied these cards to the board “${name}” on Stats.`, undoOp({ op: 'board.delete', id }));
	}
	/** The Number picked in its row on Today, which shows instead of the one picked here until one is picked here. */
	const row = $derived(data.row ?? null);
	async function headline(card: StatCard, title: string) {
		const h = headlineChange(data.habit, data.headline, card, title, row);
		if (await op(h.change, h.said, undoOp(h.undo))) retireHint('stats-tab-today');
	}
	const offer = $derived({ catalog: data.catalog, measures: data.measures, hidden: data.hidden });
	const today = $derived(
		todayChoices(
			data.todayOptions ?? [],
			data.items.filter((i) => i.card.look.chart === 'tile' || chartsOf(i.card, offer).includes('tile')).map((i) => ({ card: i.card, title: i.card.title || autoTitle(i.card, data.catalog, data.measures) })),
			data.headline,
			row ? (row === 'none' ? 'No number' : STATS[row]) : null
		)
	);
	async function pickToday(pick: TodayChoice) {
		if (pick.value === today.value) return;
		const h = todayChange(data.habit, data.headline, pick, row);
		if (await op(h.change, h.said, undoOp(h.undo))) retireHint('stats-tab-today');
	}
</script>

<svelte:head><title>{data.habit.name} stats · ittracks</title></svelte:head>

<div class="stats-page page-wide">
	<TitleLine
		title={phone.current ? 'Stats' : data.habit.name}
		back={phone.current ? { href: `/habits/${data.habit.id}`, label: data.habit.name } : { href: '/habits', label: 'Habits' }}
		hint={phone.current ? `${data.habit.name} · ${data.customized ? 'your own cards' : 'made from what it logs'}` : data.customized ? 'Your own cards' : 'Made from what it logs'}
		add={{ label: 'New card', row: 'Card on this page', onclick: () => (adding = true) }}
		addHidden={adding}
		more={tabMore(data.customized, reset, data.items.length ? copyToBoard : undefined, `/stats/insights?habit=${data.habit.id}`)}
		state={phone.current && data.items.length > 1 ? { label: 'Arrange', pressed: arranging, onchange: (on) => (arranging = on), hint: 'Drag a card by its ⠿ to move it.' } : undefined}
	/>
	<RecordTabs habit={data.habit.id} at="stats" />

	<TodayNumber habit={data.habit.name} choices={today.choices} value={today.value} onpick={pickToday} />

	<Hint id={['stats-words', 'stats-tab-today', 'stats-insights']} when={!phone.current && data.items.length > 0 && !adding} />

	<CardGrid
		items={data.items}
		where={{ habit: data.habit.id }}
		board={{ range: '30d', filter: { areas: [], tags: [], habit: data.habit.id, identity: null, direction: 'all' } }}
		catalog={data.catalog}
		measures={data.measures}
		hidden={data.hidden}
		suggested={data.suggested}
		gallery={data.gallery}
		bind:adding
		{arranging}
		csv={(id) => `/stats/export?habit=${data.habit.id}&card=${id}`}
		today={data.today}
		headlines={data.headline && !row ? [data.headline.id] : []}
		onheadline={headline}
	/>
	{#if !data.items.length && !adding}
		<p class="empty-range">This habit has no cards yet. <button type="button" class="link" onclick={() => (adding = true)}>Add a card</button> from what it logs, the Gallery, a question, or your own.</p>
	{/if}
	{#if !data.customized && data.items.length && !phone.current}
		<p class="muted meta foot">These cards are made from what {data.habit.name} logs. Change one in its words or its ⋯, or move one by its ⠿, to make them your own.</p>
	{/if}
</div>

<style>
	.foot {
		margin-top: var(--space-section);
		text-align: center;
	}
</style>
