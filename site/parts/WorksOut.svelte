<script lang="ts">
	// A formula over what is logged, drawn three of the ways Stats can draw it.
	import { inWords, MEASURES, WAYS_TO_DRAW } from '../facts.ts';
	import Chart from './Chart.svelte';
	import Section from './Section.svelte';
	import Word from './Word.svelte';

	const DRAWN = ['a line', 'bars', 'one number'] as const;

	let at = $state(0);
	let drawn = $state(0);
	const m = $derived(MEASURES[at]);
	const last = $derived(m.weeks[m.weeks.length - 1]);
</script>

<Section lead="Write a formula over what you log, and draw it in any of {inWords(WAYS_TO_DRAW)} ways. The boards are yours to fill and arrange.">
	{#snippet sentence()}
		It works out <Word word={m.word} press={() => (at = (at + 1) % MEASURES.length)} after="," />
		as <Word word={DRAWN[drawn]} press={() => (drawn = (drawn + 1) % DRAWN.length)} after="." />
	{/snippet}
	<div class="pane pad">
		<div>
			<h3 class="title">{m.name}</h3>
			<p class="meta">{m.of}</p>
		</div>
		<div class="drawn">
			{#if DRAWN[drawn] === 'one number'}
				<p class="number">{last}</p>
				<p class="meta">{m.unit}, this week</p>
			{:else}
				<Chart values={m.weeks} as={DRAWN[drawn] === 'bars' ? 'bars' : 'line'} label="{m.name} over twelve weeks, from {m.weeks[0]} to {last} {m.unit}" from="Oct 5" to="Dec 21" />
			{/if}
		</div>
		<p>Last {last} {m.unit}. {m.said}</p>
		<code class="code">{m.formula}</code>
	</div>
</Section>

<style>
	.drawn { min-height: 11rem; display: flex; flex-direction: column; justify-content: center; }
	.number { font-size: 4.5rem; line-height: 5.5rem; font-weight: 600; letter-spacing: -0.02em; }
	@media (max-width: 30rem) { .drawn { min-height: 8.75rem; } }
</style>
