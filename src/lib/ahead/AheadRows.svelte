<script lang="ts">
	// What is due on a day still to come: a line for each habit (its name, then when, which Variant and what is inside it)
	// and each to-do. Only looked at; a habit's line opens its page.
	import type { AheadDay, AheadRow } from '#lib/server/ahead.ts';
	import { rowSays } from './ahead';

	let { rows, todos = [], label }: { rows: AheadRow[]; todos?: AheadDay['todos']; label: string } = $props();
</script>

<ul class="ahead-rows" aria-label={label}>
	{#each rows as r (r.habitId)}
		{@const says = rowSays(r)}
		<li><a href="/habits/{r.habitId}">{r.name}{#if says}<span class="meta">{says}</span>{/if}</a></li>
	{/each}
	{#each todos as t (t.id)}
		<li class="ahead-todo">{t.text}<span class="meta">{[t.time, t.by ? 'to do by this day' : 'to do'].filter(Boolean).join(' · ')}</span></li>
	{/each}
</ul>

<style>
	.ahead-rows {
		display: grid;
		gap: var(--space-tight);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	a,
	.ahead-todo {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: var(--space-inline);
		color: var(--ink);
		overflow-wrap: anywhere;
	}
	a {
		text-decoration: none;
	}
	@media (hover: hover) {
		a:hover {
			text-decoration: underline;
		}
	}
	.meta {
		color: var(--ink-muted);
	}
	@media (max-width: 39.99rem) {
		.ahead-rows {
			gap: 0;
		}
		a,
		.ahead-todo {
			align-content: center;
			min-block-size: var(--target-touch);
		}
	}
</style>
