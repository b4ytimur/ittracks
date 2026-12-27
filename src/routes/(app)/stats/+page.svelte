<script lang="ts">
	import { ex } from '#lib/turn.svelte.ts';
	import { tick } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { showError, showToast } from '#lib/toast.svelte.ts';
	import { hintNow } from '#lib/hints.ts';
	import { retireHint, seenHints } from '#lib/hints-client.svelte.ts';
	import { boardSaid, copyName, filtersOn, habitPick, liveFirst } from '#lib/stats/boards.ts';
	import { addBoard, putBoardBack, sameBoard, statsOp, unaddBoard, undoOp } from '#lib/stats/client.ts';
	import type { BoardOffer } from '#lib/stats/auto.ts';
	import { newId, RANGES, rangeLabel, type BoardFilter } from '#lib/stats/model.ts';
	import { sinceReady } from '#lib/stats/builder-words.ts';
	import BoardTabs from '#lib/stats/ui/BoardTabs.svelte';
	import CardGrid from '#lib/stats/ui/CardGrid.svelte';
	import Hint from '#lib/ui/Hint.svelte';
	import Tour from '#lib/ui/Tour.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetTicks from '#lib/ui/SheetTicks.svelte';
	import PagePair from '#lib/ui/PagePair.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import MenuButton, { type Way } from '#lib/ui/MenuButton.svelte';
	import { readPhone } from '#lib/wide.ts';

	let { data } = $props();
	const phone = readPhone();

	// No Edit: a card's words, chart and size change where they stand, its grip moves it, and the board's own acts
	// (rename, copy, move, delete) are in the Boards ⋯, with its tabs dragged to move them (BoardTabs).
	let adding = $state(false);
	let newBoard = $state(false);
	let boardName = $state('');

	const board = $derived(data.board);
	const filterCount = $derived(board ? filtersOn(board.filter) : 0);
	// The New board panel and the since date belong to the board they were opened on.
	let openOn = $state<string | null>(null);
	$effect(() => {
		const id = board?.id ?? null;
		if (id === openOn) return;
		openOn = id;
		newBoard = false;
		sinceOpen = false;
		arranging = false;
	});

	// A first look at Stats with nothing on it: its tour, and no hint beside it while it stands.
	const tourWhen = $derived(!board || board.cards.length === 0 || !data.logged);
	const touring = $derived(tourWhen && hintNow(seenHints(), ['stats-tour']) === 'stats-tour');
	const drillable = $derived(data.items.some((i) => i.result && !i.result.empty && ['bars', 'line', 'calendar'].includes(i.result.chart)));

	async function op(body: Record<string, unknown>, done?: string) {
		try {
			const r = await statsOp(body);
			await refreshAll();
			if (done) showToast(done);
			return r;
		} catch (e) {
			showToast((e as Error).message);
			return null;
		}
	}

	/** The board's range or filter words change in place, with its line in the band and the Undo that puts back what this change touched. */
	async function patch(p: { range: string } | { filter: Partial<BoardFilter> }) {
		if (!board || ('range' in p && p.range === board.range)) return;
		const { id, name, filter } = board;
		// Only the words this change sets, so its Undo keeps the ones changed since; an Area or Tag list goes back one
		// by one (Clear filters' Undo), so one toggled on since stays.
		const lists = ['areas', 'tags'] as const;
		const words = (f: Partial<BoardFilter>) => Object.fromEntries(Object.keys(f).filter((k) => !(lists as readonly string[]).includes(k)).map((k) => [k, filter[k as keyof BoardFilter]]));
		const back = (f: Partial<BoardFilter>) =>
			lists.flatMap((list) => {
				const to = f[list];
				if (!to) return [];
				const from = filter[list];
				return [...from.filter((v) => !to.includes(v)).map((value) => ({ list, value, on: true })), ...to.filter((v) => !from.includes(v)).map((value) => ({ list, value, on: false }))];
			});
		const was = 'range' in p ? { range: board.range } : { filter: words(p.filter), toggle: back(p.filter) };
		const said = boardSaid(name, 'range' in p ? p : { filter: { ...filter, ...p.filter } });
		if (await op({ op: 'board.patch', id, ...p })) showToast(said, undoOp({ op: 'board.patch', id, ...was }));
	}
	const setFilter = (f: Partial<BoardFilter>) => patch({ filter: f });
	const clearFilter = () => setFilter({ areas: [], tags: [], habit: null, identity: null, direction: 'all' });
	/** An Area or Tag on or off: its Undo turns that one back on the filter as it is then, so one toggled since stays. */
	async function toggle(list: 'areas' | 'tags', value: string) {
		if (!board) return;
		const { id, name, filter } = board;
		const on = !filter[list].includes(value);
		const said = boardSaid(name, { filter: { ...filter, [list]: on ? [...filter[list], value] : filter[list].filter((x) => x !== value) } });
		if (await op({ op: 'board.patch', id, toggle: [{ list, value, on }] })) showToast(said, undoOp({ op: 'board.patch', id, toggle: [{ list, value, on: !on }] }));
	}

	// ----- The range: one button, its menu in three groups (calendar, rolling, the rest) -----
	// Since a date… is the menu's last item: it opens a date box beside the button. A date box gives a date after each part
	// typed, so a typed date is kept on Enter or on leaving the box, and one picked from its calendar at once; never part
	// way through typing.
	let sinceOpen = $state(false);
	let rangeAt = $state<HTMLElement>();
	let sinceBox = $state<HTMLInputElement>();
	let sinceTyped = false;
	const since = $derived(board?.range.startsWith('since:') ? board.range.slice(6) : '');
	const RANGE_GROUPS: [string, (keyof typeof RANGES)[]][] = [
		['Calendar', ['week', 'month', 'year']],
		['Rolling', ['7d', '30d', '90d', '12m']],
		['Other', ['all']]
	];
	const rangeWays = $derived<Way[]>(
		board
			? [
					...RANGE_GROUPS.flatMap(([name, ks]) => [
						{ label: name, heading: true },
						...ks.map((k) => ({ label: RANGES[k], checked: board.range === k, onselect: () => void patch({ range: k }) }))
					]),
					{ label: since ? rangeLabel(board.range) : 'Since a date…', checked: !!since, onselect: () => (sinceOpen = true) }
				]
			: []
	);
	async function closeSince(refocus = true) {
		sinceOpen = false;
		sinceTyped = false;
		if (!refocus) return;
		await tick();
		rangeAt?.querySelector('button')?.focus();
	}
	/** Close the box, keeping the date in it when it is typed in full. */
	function keepSince(refocus: boolean) {
		if (!sinceOpen) return;
		const d = sinceBox?.value ?? '';
		void closeSince(refocus);
		if (sinceReady(d)) void patch({ range: `since:${d}` });
	}
	function sinceKey(e: KeyboardEvent) {
		if (e.key === 'Enter') return void (e.preventDefault(), keepSince(true));
		if (e.key === 'Escape') return void (e.preventDefault(), closeSince());
		sinceTyped = true;
	}

	/** A board from a template, or an empty one by its name (addBoard in client.ts, with the pack a template may bring).
	 *  One Undo takes the board away, and the pack with it. */
	let making = $state(false);
	async function makeBoard(t: BoardOffer | null) {
		if (making) return;
		making = true;
		const from = board?.id ?? null;
		const name = t ? t.name : boardName.trim() || 'New board';
		const r = await addBoard(t, name);
		making = false;
		if (!r.ok) {
			// A pack taken in on the way changed the page, whether it went back or stays.
			if (r.took) await refreshAll().catch(() => {});
			showError(r.error, () => void makeBoard(t));
			if (r.packStays) showError(r.packStays);
			return;
		}
		const { id, pack } = r;
		await refreshAll().catch(() => {});
		retireHint('stats-boards-menu');
		boardName = '';
		await goto(`?board=${id}`);
		newBoard = false;
		// An empty board opens its card picker; Close leaves the title line's New card.
		if (!t) adding = true;
		// The board as it was made: cards added or anything changed since don't go without a way back.
		const made = data.board?.id === id ? $state.snapshot(data.board) : null;
		showToast(pack ? `Added the board “${name}”, and the ${pack.name} pack with it.` : `Added the board “${name}”.`, async () => {
			const u = await unaddBoard(id, pack);
			if (!u.ok) return u.error;
			await goto(from ? `/stats?board=${from}` : '/stats');
			// The board is gone either way; a pack that can't go back stays, and the band says why.
			if (u.packStays) showError(`Took the board “${name}” away. ${u.packStays}`);
			const gone = u.gone;
			if (gone && !sameBoard(gone.board, made))
				showToast(`Deleted the board “${gone.board.name}”, with its changes since it was added.`, async () => {
					const back = await putBoardBack(gone, u.packBack && pack ? pack.id : null);
					if (back === true) await goto(`/stats?board=${gone.board.id}`);
					return back;
				});
			return true;
		});
	}
	/** A copy of this board with its cards, right after it; its Undo takes the copy away. */
	async function copyBoard() {
		if (!board) return;
		const from = $state.snapshot(board);
		const copy = { ...from, id: newId(), name: copyName(from.name), template: null };
		const index = data.boards.findIndex((b) => b.id === from.id) + 1;
		if (!(await op({ op: 'board.restore', board: copy, index, open: false }))) return;
		retireHint('stats-boards-menu');
		await goto(`?board=${copy.id}`);
		showToast(`Copied “${from.name}” to “${copy.name}”.`, async () => {
			try {
				await statsOp({ op: 'board.delete', id: copy.id });
			} catch (e) {
				return (e as Error).message;
			}
			await goto(`/stats?board=${from.id}`);
			return true;
		});
	}
	async function deleteBoard() {
		if (!board) return;
		const index = data.boards.findIndex((b) => b.id === board.id);
		const copy = $state.snapshot(board);
		const open = data.open === board.id;
		const r = await op({ op: 'board.delete', id: board.id });
		if (r) {
			await goto('/stats', { reset: false }); // focus stays on the Boards ⋯, as a board pick keeps it
			scrollTo(0, 0);
			showToast(`Deleted the board “${copy.name}”`, async () => {
				await statsOp({ op: 'board.restore', board: copy, index, open });
				await goto(`/stats?board=${copy.id}`);
			});
		}
	}
	const csv = (cardId: string) => `/stats/export?board=${board?.id}&card=${cardId}`;
	const opensWith = $derived<Way[]>(
		board
			? [
					{ label: 'Stats opens with the last board', checked: data.open === 'last', onselect: () => void op({ op: 'open', value: 'last' }) },
					{ label: 'Stats opens with this board', checked: data.open === board.id, onselect: () => void op({ op: 'open', value: board.id }) }
				]
			: []
	);
	const boardWays = $derived<Way[]>([
		{ label: 'New board…', onselect: () => (newBoard = true) },
		...(board ? [{ label: 'Copy this board', onselect: copyBoard }] : [])
	]);
	/** The title line's ⋯: what reaches past this board. */
	const more = $derived<Way[]>([
		...(phone.current && board ? [{ label: 'Filter', value: filterCount ? `${filterCount} on` : undefined, onselect: () => filterSheet?.show() }] : []),
		{ label: 'Insights: ask your logs a question', href: '/stats/insights' },
		{ label: 'Download every log as CSV', href: '/stats/export?all=1', download: true },
		{ label: 'Your measures', href: '/settings#measures' }
	]);
	let filterSheet = $state<Sheet>();
	/** On a phone the cards are moved in a state of their own, entered from the ⋯. */
	let arranging = $state(false);
</script>

<svelte:head><title>Stats · ittracks</title></svelte:head>

{#snippet template(t: BoardOffer)}
	<li>
		<button type="button" class="tpl" aria-busy={making} onclick={() => makeBoard(t)}>
			<strong>{t.name}</strong>
			<span class="muted meta">{t.blurb}</span>
			{#if t.pack}<span class="meta">Adds the {t.pack.name} pack too.</span>{:else if t.like}<span class="meta">The plain version of {t.like}.</span>{/if}
		</button>
	</li>
{/snippet}

<!-- The ⌄ on the range and Filter buttons: each opens something under it. -->
{#snippet chevron()}<svg class="opens" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>{/snippet}

{#snippet newBoardPanel(first: boolean)}
	<section class="card new" aria-labelledby="new-board-title">
		<div class="bar">
			<!-- Opened from the Boards ⋯, focus comes to it, so the templates are the next stop. -->
			<h2 id="new-board-title" tabindex="-1" {@attach (h) => void (!first && h.focus())}>{first ? 'Make a board' : 'New board'}</h2>
			{#if !first}<button type="button" class="quiet" onclick={() => (newBoard = false)}>Close</button>{/if}
		</div>
		<p class="muted meta">
			{first ? 'A board is a page of cards, each reading your logs one way. ' : ''}Start from a template, made from the habits and Tasks you already have, or start empty.
		</p>
		<ul class="list templates">
			{#each data.templates.first as t (t.id)}{@render template(t)}{/each}
		</ul>
		{#if data.templates.more.length}
			<!-- The rest: plain ones a pack of yours replaced, and those of packs you haven't taken, which bring their pack. -->
			<p class="muted meta more-label" id="more-templates">More templates, from packs and in plain words</p>
			<ul class="list templates" aria-labelledby="more-templates">
				{#each data.templates.more as t (t.id)}{@render template(t)}{/each}
			</ul>
		{/if}
		<form class="row" onsubmit={(e) => (e.preventDefault(), makeBoard(null))}>
			<label class="grow">Or an empty board called <input bind:value={boardName} maxlength="40" placeholder={ex('board')} /></label>
			<button>Create</button>
		</form>
	</section>
{/snippet}

<!-- What the board leaves out: under its Filter button, and on a phone in a sheet from the ⋯. -->
{#snippet filterHabits(board: NonNullable<typeof data.board>)}
	<label>
		Habits
		<select value={board.filter.direction} onchange={(e) => setFilter({ direction: (e.currentTarget as HTMLSelectElement).value as BoardFilter['direction'] })}>
			<option value="all">Building and breaking</option>
			<option value="build">Only building habits</option>
			<option value="break">Only breaking habits</option>
		</select>
	</label>
	<label>
		One habit
		<select value={board.filter.habit ?? ''} onchange={(e) => setFilter({ habit: (e.currentTarget as HTMLSelectElement).value || null })}>
			<option value="">Every habit</option>
			<!-- Archived ones after the live ones: a board can still read their history. -->
			{#each liveFirst(data.catalog.habits) as h (h.id)}<option value={h.id}>{habitPick(h)}</option>{/each}
		</select>
	</label>
	{#if data.catalog.identities.length}
		<label>
			Identity
			<select value={board.filter.identity ?? ''} onchange={(e) => setFilter({ identity: (e.currentTarget as HTMLSelectElement).value || null })}>
				<option value="">Any</option>
				{#each data.catalog.identities as i (i.id)}<option value={i.id}>{i.name}</option>{/each}
			</select>
		</label>
	{/if}
{/snippet}
<!-- On a phone, in its sheet: a part for each thing it filters by. -->
{#snippet filterParts()}
	{#if board}
		<SheetPart name="Which habits">{@render filterHabits(board)}</SheetPart>
		{#if data.catalog.areas.length}<SheetPart name="Areas"><SheetTicks label="Areas" options={data.catalog.areas.map((a) => ({ value: a.id, label: a.name }))} on={board.filter.areas} onturn={(id) => toggle('areas', id)} /></SheetPart>{/if}
		{#if data.catalog.tags.length}<SheetPart name="Tags"><SheetTicks label="Tags" options={data.catalog.tags.map((t) => ({ value: t, label: t }))} on={board.filter.tags} onturn={(t) => toggle('tags', t)} /></SheetPart>{/if}
		{#if filterCount}<div class="card ways"><button type="button" onclick={clearFilter}>Clear filters</button></div>{/if}
	{/if}
{/snippet}
{#snippet filterFields()}
	{#if board}
		{@render filterHabits(board)}
		{#if data.catalog.areas.length}
			<div>
				<div class="muted meta">Areas</div>
				<div class="chips">
					{#each data.catalog.areas as a (a.id)}
						<button type="button" class="toggle" aria-pressed={board.filter.areas.includes(a.id)} onclick={() => toggle('areas', a.id)}>{a.name}</button>
					{/each}
				</div>
			</div>
		{/if}
		{#if data.catalog.tags.length}
			<div>
				<div class="muted meta">Tags</div>
				<div class="chips">
					{#each data.catalog.tags as t (t)}
						<button type="button" class="toggle" aria-pressed={board.filter.tags.includes(t)} onclick={() => toggle('tags', t)}>{t}</button>
					{/each}
				</div>
			</div>
		{/if}
		{#if filterCount}
			<button type="button" onclick={clearFilter}>Clear filters</button>
		{/if}
	{/if}
{/snippet}

<div class="stats-page page-wide">
	<TitleLine
		title="Stats"
		hint={[board ? `${board.cards.length} ${board.cards.length === 1 ? 'card' : 'cards'}` : '', phone.current && filterCount ? `Filter is on (${filterCount})` : ''].filter(Boolean).join(' · ')}
		add={board ? { label: 'New card', row: 'Card on this board', onclick: () => (adding = true) } : undefined}
		addHidden={adding}
		{more}
		state={phone.current && board && board.cards.length > 1 ? { label: 'Arrange', pressed: arranging, onchange: (on) => (arranging = on), hint: 'Drag a card by its ⠿ to move it.' } : undefined}
	/>
	<PagePair at="/stats" />

	<Tour id="stats-tour" when={tourWhen && !phone.current} />

	{#snippet boardTabs()}<BoardTabs boards={data.boards} current={board?.id ?? null} before={boardWays} after={opensWith} ondelete={deleteBoard} />{/snippet}
	{#if !phone.current}{@render boardTabs()}{/if}
	<Hint id="stats-boards-menu" when={!phone.current && !touring && !newBoard && data.boards.length > 0 && data.boards.every((b) => b.template)} />

	{#if !board}
		<!-- No boards: the add itself, not a pointer to the ⋯. -->
		{@render newBoardPanel(true)}
	{:else}
		{#if newBoard}{@render newBoardPanel(false)}{/if}
		<div class="filters" class:pair={phone.current}>
			<span class="range" bind:this={rangeAt}
				><MenuButton class="label drop-box" label="Range: {rangeLabel(board.range)}" menuLabel="Range" items={rangeWays} align="start"
					>{#snippet trigger()}{#if !phone.current}<span class="range-word">Range</span>{/if}<span class="range-now">{rangeLabel(board.range)}</span>{@render chevron()}{/snippet}</MenuButton
				></span
			>
			{#if phone.current}{@render boardTabs()}{/if}
			{#if sinceOpen}
				<label class="since">
					<span class="vh">Since</span>
					<input
						type="date"
						class="w-text"
						bind:this={sinceBox}
						value={since}
						max={data.today}
						onkeydown={sinceKey}
						onpointerdown={() => (sinceTyped = false)}
						onchange={() => !sinceTyped && keepSince(true)}
						onblur={() => keepSince(false)}
						{@attach (el) => (el as HTMLInputElement).focus()}
					/>
				</label>
			{/if}
			{#if !phone.current}<details class="filter">
				<summary class="button label drop-box">Filter{filterCount ? ` (${filterCount})` : ''}{@render chevron()}</summary>
				<div class="card pop stack">
					{@render filterFields()}
				</div>
			</details>{/if}
		</div>

		{#if !data.logged}
			<p class="muted">Log a habit and your numbers show up here.</p>
		{/if}

		<!-- New card in the title line is the board's one add, as on a habit's Stats; an empty board offers it in place too. -->
		{#if board.cards.length === 0 && !adding}
			<p class="empty-range">This board has no cards yet. <button type="button" class="link" onclick={() => (adding = true)}>Add a card</button> from your habits, the Gallery, a question, or your own.</p>
		{/if}

		<!-- Above the cards, so not while the picker stands there with its own; the picker's waits for the tour. -->
		<Hint id={drillable ? ['stats-words', 'stats-drill', 'stats-insights'] : ['stats-words', 'stats-insights']} when={!phone.current && !touring && !adding && board.cards.length > 0} />
		{#if phone.current}<Hint id="phone-card" when={!adding && !arranging && board.cards.length > 0} />{/if}

		<CardGrid
			items={data.items}
			where={{ board: board.id }}
			board={{ range: board.range, filter: board.filter }}
			catalog={data.catalog}
			measures={data.measures}
			hidden={data.hidden}
			suggested={data.suggested}
			gallery={data.gallery}
			bind:adding
			{arranging}
			hints={!touring}
			today={data.today}
			{csv}
			onclearfilter={clearFilter}
		/>
		{#if phone.current}<Sheet title="Filter" bind:this={filterSheet}>{@render filterParts()}</Sheet>{/if}
	{/if}
</div>

<style>
	.new,
	.new h2 {
		margin-top: 0;
	}
	/* It floats over the range pills, a row's gap above them, so its shadow has room. */
	.new {
		margin-bottom: var(--space-group);
	}
	.templates {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: var(--space-inline);
		margin-bottom: var(--space-group);
	}
	.templates li + li {
		margin-top: 0;
	}
	.more-label {
		margin: 0 0 var(--space-inline);
	}
	.tpl {
		width: 100%;
		height: 100%;
		text-align: left;
		display: flex;
		flex-direction: column;
		gap: var(--space-tight);
	}
	.filters {
		display: flex;
		gap: var(--space-inline);
		align-items: center;
		margin-bottom: var(--space-group);
		flex-wrap: wrap;
	}
	/* The range: one button saying Range and what it is now, its menu hanging from the button's start edge. */
	.range {
		position: relative;
		display: inline-flex;
	}
	/* Range and Filter are secondary boxes (Button) in the label type, a ⌄ at the end: each opens something under it. */
	.filters :global(.drop-box) {
		gap: var(--space-inline);
		padding-inline: var(--space-group) var(--space-inline);
	}
	/* A phone's two, the range and the board, are for a thumb. */
	.filters.pair :global(.drop-box) {
		min-block-size: var(--target-touch);
		max-inline-size: 100%;
	}
	.range-word {
		color: var(--ink-muted);
	}
	.range-now {
		font-weight: 600;
	}
	.opens {
		flex: none;
		color: var(--ink-muted);
	}
	/* The since date stands beside the range button, as wide as a date. */
	.since {
		display: inline-flex;
	}
	.filter {
		position: relative;
	}
	/* The summary is a button beside the range; only the disclosure marker goes. */
	.filter summary {
		list-style: none;
	}
	.filter summary::-webkit-details-marker {
		display: none;
	}
	/* A popover hangs 4px under its trigger. */
	.filter .pop {
		position: absolute;
		z-index: var(--z-popover);
		top: calc(100% + var(--space-tight));
		left: 0;
		width: min(22rem, calc(100vw - 2 * var(--space-group)));
		box-shadow: var(--shadow-popover);
	}
</style>
