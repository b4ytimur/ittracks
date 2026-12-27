<script lang="ts">
	// How a habit goes, at a glance: one or two large figures over its last weeks, a line a week and a mark a day. It is a
	// picture, read as one: the chain's own page has the days to press.
	import { daysSay, type ChainDay, type Figure } from './chain-days';
	import { weekdayNames } from '#lib/describe.ts';

	let {
		figures,
		days,
		today
	}: {
		figures: Figure[];
		/** Whole weeks, Monday first. */
		days: ChainDay[];
		today: string;
	} = $props();
	const weeks = $derived(days.length / 7);
	const says = $derived(daysSay(days));
</script>

<section class="card goes" aria-label="How it goes">
	{#if figures.length}
		<div class="goes-figures">
			{#each figures as f (f.name)}<p><span class="num goes-figure">{f.value}</span> <span class="meta">{f.name}</span></p>{/each}
		</div>
	{/if}
	<div class="goes-days" role="img" aria-label="{weeks === 1 ? 'This week' : `The last ${weeks} weeks`}: {says || 'nothing yet'}">
		{#each weekdayNames as d (d)}<span class="note muted">{d.charAt(0)}</span>{/each}
		{#each days as d (d.date)}<i data-day={d.mark ?? undefined} aria-current={d.date === today ? 'date' : undefined}></i>{/each}
	</div>
</section>
