<script lang="ts">
	// One of a phone's folded lists: a line with its name and how many it holds, and its rows under it once open
	// (day-list.css). Several stand in one card, a line between two, so what isn't for now takes one row each. One can hold
	// more of them (History's earlier days).
	import type { Snippet } from 'svelte';

	let {
		title,
		count,
		open,
		onfold,
		children
	}: {
		title: string;
		/** How many are in it, or how far it is (3 of 4); none says nothing. */
		count?: number | string;
		open: boolean;
		onfold: () => void;
		children: Snippet;
	} = $props();
	const uid = $props.id();
</script>

<section class="fold-part" aria-label={title}>
	<h2>
		<button type="button" class="fold-line" aria-expanded={open} aria-controls={open ? uid : undefined} onclick={onfold}><span class="chev" aria-hidden="true">›</span><span class="fold-name">{title}</span>{#if count}<span class="meta num">{count}</span>{/if}</button>
	</h2>
	{#if open}<div class="fold-body" id={uid}>{@render children()}</div>{/if}
</section>
