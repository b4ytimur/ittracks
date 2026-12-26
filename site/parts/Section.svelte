<script lang="ts">
	// One thing the app does: the sentence with its words, a line on it, and what it makes, beside them or below.
	import type { Snippet } from 'svelte';
	let { sentence, lead, children }: { sentence: Snippet; lead: string; children: Snippet } = $props();
</script>

<section class="wide">
	<div class="stack">
		<h2>{@render sentence()}</h2>
		<p class="lead">{lead}</p>
	</div>
	<div class="made">{@render children()}</div>
</section>

<style>
	section { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 30rem); gap: 4.5rem; padding-block: 3.75rem; align-items: start; }
	h2 { --word-line: 3px; font-size: 3rem; line-height: 1.14; letter-spacing: -0.035em; text-wrap: balance; }
	.lead { max-width: 31.25rem; }
	@media (max-width: 56.25rem) {
		section { grid-template-columns: minmax(0, 1fr); gap: 1.75rem; padding-block: 2.25rem; }
		h2 { font-size: 2.125rem; }
	}
</style>
