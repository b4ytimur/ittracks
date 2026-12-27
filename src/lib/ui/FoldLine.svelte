<script lang="ts">
	// One of a phone's folded lists: a line with its name and how many it holds, and its rows under it once open
	// (day-list.css). Folded ones stand together as one card, a line between two, so what isn't for now takes one row each;
	// an open one is a card of its own. One can hold more of them (History's earlier days).
	import type { Snippet } from 'svelte';

	let {
		title,
		count,
		line = '',
		grip,
		open,
		onfold,
		children
	}: {
		title: string;
		/** How many are in it, or how far it is (3 of 4); none says nothing. */
		count?: number | string;
		/** What it comes to, under its name while it is folded: one line, cut where the room ends. */
		line?: string;
		/** Its grip, where the lines can be moved. */
		grip?: Snippet;
		open: boolean;
		onfold: () => void;
		children: Snippet;
	} = $props();
	const uid = $props.id();
</script>

<section class="card fold-part" class:open aria-label={title}>
	<h2 class:gripped={!!grip}>
		{#if grip}{@render grip()}{/if}<button type="button" class="fold-line" aria-expanded={open} aria-controls={open ? uid : undefined} onclick={onfold}><span class="chev" aria-hidden="true">›</span><span class="fold-name">{title}{#if line && !open}<span class="fold-says meta num">{line}</span>{/if}</span>{#if count}<span class="meta num">{count}</span>{/if}</button>
	</h2>
	{#if open}<div class="fold-body" id={uid}>{@render children()}</div>{/if}
</section>
