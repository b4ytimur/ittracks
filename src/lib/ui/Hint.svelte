<script lang="ts">
	// A hint beside its thing: one line, in a Notice, with Got it. Given several, it shows the first that isn't done with,
	// so a place never stacks hints, and a page shows one notice at a time (stand, in hints-client). Its words are
	// chosen as it appears and stay while it stands (src/lib/hints.ts). Got it takes the Notice away, focus moves on to
	// the control after it, and the page's next hint waits for another visit.
	import { untrack } from 'svelte';
	import { hintNow, hintText, type HintId } from '#lib/hints.ts';
	import { retireFrom, seenHints, stand } from '#lib/hints-client.svelte.ts';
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

	const wants = $derived(when ? hintNow(seenHints(), Array.isArray(id) ? id : [id]) : null);
	const stands = stand(() => !!wants);
	const now = $derived(stands() ? wants : null);
	const turn = untrack(turnNow);
	const uid = $props.id();
	let box = $state<HTMLElement>();
</script>

{#if now}
	<div class="notice ob-hint" role="note" data-hint={now} bind:this={box}>
		<span class="notice-text" id="{uid}-t">{hintText(now, turn)}</span>
		<span class="notice-acts"><button type="button" class="quiet" aria-describedby="{uid}-t" onclick={() => now && box && retireFrom(now, box)}>Got it</button></span>
	</div>
{/if}
