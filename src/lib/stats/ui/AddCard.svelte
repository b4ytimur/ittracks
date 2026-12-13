<script lang="ts">
	// Adding a card: cards made from your own habits, a gallery of common questions, a question to start from, or your
	// own. Each ready card says in a line what it draws.
	import { untrack } from 'svelte';
	import Hint from '#lib/ui/Hint.svelte';
	import { CHARTS, makeCard, type StatCard } from '../model';
	import { CHART_ABOUT } from '../builder-words';
	import { QUESTIONS } from '../questions';

	let {
		suggested,
		gallery,
		after = null,
		hint = true,
		onadd,
		onbuild,
		oncancel
	}: {
		suggested: { group: string; cards: StatCard[] }[];
		gallery: { group: string; cards: StatCard[] }[];
		/** The card the new one goes after, by its title (its ⋯ › Add a card after this); otherwise it goes at the end. */
		after?: string | null;
		/** Whether its hint may show: not beside a hint of the page's. */
		hint?: boolean;
		onadd: (card: StatCard) => void;
		onbuild: (card: StatCard) => void;
		oncancel: () => void;
	} = $props();

	const uid = $props.id();
	let tab = $state<'suggested' | 'gallery'>(untrack(() => (suggested.length ? 'suggested' : 'gallery')));
	const groups = $derived(tab === 'suggested' ? suggested : gallery);
	const fresh = (c: StatCard) => ({ ...structuredClone(c), id: makeCard({}).id });
</script>

<section class="card float add">
	<div class="bar">
		<!-- Focus comes here as it opens: the title line's New card, which opened it, steps back while it is open. -->
		<h2 tabindex="-1" {@attach (h) => h.focus()}>{after ? `Add a card after “${after}”` : 'Add a card'}</h2>
		<button type="button" class="quiet" onclick={oncancel}>Close</button>
	</div>
	<Hint id="stats-add-card" when={hint} />
	<!-- The other ways to add, first in the body and over the tabs: secondaries, since the view's one primary is elsewhere. -->
	<div class="start l-stack">
		<div><button type="button" onclick={() => onbuild(makeCard({ look: { chart: 'bars', size: 'wide' }, overTime: 'sum' }))}>Build your own</button></div>
		<div class="questions">
			<p class="meta muted">Or start from a question, and pick what it is about next:</p>
			<div class="chips">
				{#each QUESTIONS as q (q.label)}<button type="button" class="toggle" onclick={() => onbuild(q.card())}>{q.label}</button>{/each}
			</div>
		</div>
	</div>
	<div class="subtabs">
		<div class="subtabs-row" role="tablist" aria-label="Cards to add">
			<button type="button" class="tab" role="tab" id="{uid}-suggested" aria-controls="{uid}-panel" aria-selected={tab === 'suggested'} data-reserve="From your habits" onclick={() => (tab = 'suggested')}>From your habits</button>
			<button type="button" class="tab" role="tab" id="{uid}-gallery" aria-controls="{uid}-panel" aria-selected={tab === 'gallery'} data-reserve="Gallery" onclick={() => (tab = 'gallery')}>Gallery</button>
		</div>
	</div>
	<div class="groups" role="tabpanel" id="{uid}-panel" aria-labelledby="{uid}-{tab}">
		{#each groups as g, gi (`${tab}-${gi}`)}
			<h3>{g.group}</h3>
			<ul class="list">
				{#each g.cards as c (c.id)}
					<li class="item">
						<div class="grow">
							<div>{c.title}</div>
							<div class="muted meta">{CHARTS[c.look.chart]}: {CHART_ABOUT[c.look.chart].charAt(0).toLowerCase()}{CHART_ABOUT[c.look.chart].slice(1)}</div>
						</div>
						<button type="button" class="quiet" onclick={() => onbuild(fresh(c))}>Change first</button>
						<button type="button" class="quiet" onclick={() => onadd(fresh(c))}>Add</button>
					</li>
				{/each}
			</ul>
		{:else}
			{#if tab === 'suggested'}
				<p class="muted">
					Cards made from your habits show up here once a habit has fields to fill in when you log it.
					<a href="/habits/new?mode=guided">New habit</a> · <a href="/library">Add a field to a Task</a> · <button type="button" class="link" onclick={() => (tab = 'gallery')}>See the Gallery</button>
				</p>
			{:else}
				<p class="muted">The Gallery fills in once you have a habit. <a href="/habits/new?mode=guided">New habit</a></p>
			{/if}
		{/each}
	</div>
</section>

<style>
	/* It floats over the cards, a row's gap above them, so its shadow has room. */
	.add {
		margin-block-end: var(--space-group);
	}
	.add h2 {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.start {
		margin-block-end: var(--space-group);
	}
	.questions .chips {
		margin-block-start: var(--space-tight);
	}
	.groups {
		max-height: 28rem;
		overflow: auto;
	}
	h3 {
		font-size: var(--font-size-meta);
		color: var(--ink-muted);
		font-weight: 500;
		margin: var(--space-group) 0 var(--space-tight);
	}
	.item {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		padding: var(--space-inline) 0;
		border-bottom: 1px solid var(--chart-grid);
	}
	.list li + li {
		margin-top: 0;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
</style>
