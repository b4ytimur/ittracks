<script lang="ts">
	// A tour: a few one-line steps for a page that is new to someone, one step at a time in a Notice, with Back, Next
	// and Got it. It stands until its last step is read or Got it is pressed, then never again (src/lib/hints.ts); a
	// step can offer a way to try it now. Its words are chosen as it appears and stay while it stands.
	// Next is one button that says Got it on the last step, so focus stays on it from step to step; Back going away on
	// the first step hands focus to it, and the tour going away hands focus on to the control after it.
	import { untrack } from 'svelte';
	import { hintNow, TOURS, tourText, type TourId } from '#lib/hints.ts';
	import { retireFrom, seenHints } from '#lib/hints-client.svelte.ts';
	import { turnNow } from '#lib/turn.svelte.ts';
	import type { TourPool } from '#lib/hints/types.ts';

	let { id, when = true }: { id: TourId; when?: boolean } = $props();

	const shown = $derived(when && hintNow(seenHints(), [id]) === id);
	const tour = $derived(TOURS[id] as TourPool[string]);
	let at = $state(0);
	const turn = untrack(turnNow);
	const uid = $props.id();
	const last = $derived(at === tour.steps.length - 1);
	const go = $derived(tour.steps[at]?.go);
	let box = $state<HTMLElement>();
	let forward = $state<HTMLButtonElement>();

	function back() {
		at--;
		if (at === 0) forward?.focus();
	}
	const done = () => box && retireFrom(id, box);
</script>

{#if shown}
	<section class="notice ob-hint tour" aria-labelledby="{uid}-t" data-tour={id} bind:this={box}>
		<span class="notice-text">
			<span class="tour-head meta"><strong id="{uid}-t">{tour.title}</strong> <span class="num">{at + 1} of {tour.steps.length}</span></span>
			<span class="tour-line" aria-live="polite">{tourText(id, at, turn)}</span>
		</span>
		<span class="notice-acts">
			{#if go}<a class="quiet" href={go.href}>{go.label}</a>{/if}
			{#if at > 0}<button type="button" class="quiet" onclick={back}>Back</button>{/if}
			<button type="button" class="quiet" bind:this={forward} onclick={() => (last ? done() : at++)}>{last ? 'Got it' : 'Next'}</button>
			{#if !last}<button type="button" class="quiet" onclick={done} aria-label="Got it: close {tour.title}">Got it</button>{/if}
		</span>
	</section>
{/if}

<style>
	.tour .notice-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-tight);
	}
</style>
