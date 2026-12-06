<script lang="ts">
	// A hint beside its thing: one line, in a Notice, with Got it. Given several, it shows the first that isn't done with,
	// so a place never stacks hints. Its words are chosen as it appears and stay while it stands (src/lib/hints.ts).
	// Got it on the last one takes the Notice away, and focus moves on to the control after it.
	import { untrack } from 'svelte';
	import { hintNow, hintText, type HintId } from '#lib/hints.ts';
	import { retireFrom, seenHints } from '#lib/hints-client.svelte.ts';
	import { turnNow } from '#lib/turn.svelte.ts';

	let {
		id,
		when = true
	}: {
		/** The hint, or the hints in the order they teach. */
		id: HintId | HintId[];
		/** Whether its thing is on the page now. */
		when?: boolean;
	} = $props();

	const now = $derived(when ? hintNow(seenHints(), Array.isArray(id) ? id : [id]) : null);
	const turn = untrack(turnNow);
	let box = $state<HTMLElement>();
</script>

{#if now}
	<div class="notice ob-hint" role="note" data-hint={now} bind:this={box}>
		<span class="notice-text">{hintText(now, turn)}</span>
		<span class="notice-acts"><button type="button" class="quiet" onclick={() => now && box && retireFrom(now, box)}>Got it</button></span>
	</div>
{/if}
