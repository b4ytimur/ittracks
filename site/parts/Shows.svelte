<script lang="ts">
	// Today, as its sentence says: which habits, in what order, and how much each row says (the app's src/lib/view-words.ts).
	import { ORDERS, ROWS, SCOPES } from '../facts.ts';
	import Section from './Section.svelte';
	import Word from './Word.svelte';

	/** In time order. `mine` is its place in "my order"; `now` says it fits this hour. */
	const HABITS = [
		{ name: 'Stretch', line: '10 min · streak 31', more: '07:00 · for “I look after my back”', act: 'Done', mine: 3, now: true },
		{ name: 'Spanish', line: '20 min · streak 19', more: 'after coffee · at the kitchen table', act: 'Done', mine: 4, now: true },
		{ name: 'Water', line: '8 glasses · streak 6', more: 'all day · one with every meal', act: 'Done', mine: 1, now: true },
		{ name: 'Gym', line: 'B · Pull & legs · streak 12', more: '18:30 · bag packed the night before', act: 'Done', mine: 0, now: false },
		{ name: 'No phone in bed', line: '5 days · resisted once this week', more: 'Instead: the book on the night table', act: 'Resisted', mine: 2, now: false, breaking: true }
	];

	let scope = $state(0);
	let order = $state(0);
	let rows = $state(0);
	let pressed = $state<Record<string, boolean>>({});

	const list = $derived.by(() => {
		const kept = HABITS.filter((h) => (SCOPES[scope] === 'what fits now' ? h.now : SCOPES[scope] === 'only breaking' ? h.breaking : true));
		if (ORDERS[order] === 'in my order') return kept.toSorted((a, b) => a.mine - b.mine);
		return ORDERS[order] === 'by name' ? kept.toSorted((a, b) => a.name.localeCompare(b.name, 'en')) : kept;
	});
	const upNext = $derived(list.find((h) => !pressed[h.name])?.name);
</script>

<Section lead="Every page is a sentence like this one. Keep the ones you like as views: one for the morning, one for Sunday.">
	{#snippet sentence()}
		It shows <Word word={SCOPES[scope]} press={() => (scope = (scope + 1) % SCOPES.length)} after="," />
		<Word word={ORDERS[order]} press={() => (order = (order + 1) % ORDERS.length)} after="," />
		<Word word={ROWS[rows]} press={() => (rows = (rows + 1) % ROWS.length)} after="." />
	{/snippet}
	<div>
		<h3 class="meta">Today, 07:40</h3>
		<ul>
			{#each list as h (h.name)}
				<li class={['pane', ROWS[rows] === 'names only' && 'tight']}>
					<div>
						<b>{h.name}</b>
						{#if ROWS[rows] !== 'names only'}<p class="meta">{h.line}</p>{/if}
						{#if ROWS[rows] === 'open rows'}<p class="meta">{h.more}</p>{/if}
					</div>
					<button type="button" class={['btn small', pressed[h.name] ? 'done' : h.name === upNext && 'main']} aria-label="{h.act}: {h.name}" aria-pressed={!!pressed[h.name]} onclick={() => (pressed[h.name] = !pressed[h.name])}>{pressed[h.name] ? '✓ ' : ''}{h.act}</button>
				</li>
			{/each}
		</ul>
	</div>
</Section>

<style>
	h3 { font-weight: 400; }
	ul { list-style: none; margin: 0.625rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.625rem; }
	li { display: flex; align-items: center; gap: 0.75rem; min-height: 4.75rem; padding: 0.9375rem 1rem; }
	li.tight { min-height: 3.5rem; padding-block: 0.5625rem; }
	li > div { flex: 1; min-width: 0; }
	b { font-size: 0.95rem; font-weight: 600; }
</style>
