<script lang="ts">
	// A tour: a few one-line steps for a page that is new to someone, one step at a time in a Notice, with Back, Next
	// and Got it. It stands until its last step is read, Got it is pressed or Escape closes it, then never again
	// (src/lib/hints.ts); a step can offer a way to try it now. Its words are chosen as it appears and stay while it
	// stands. A page shows one notice at a time (stand, in hints-client).
	// Next is one button that says Got it on the last step, so focus stays on it from step to step, and it keeps its
	// place: Back holds its room on the first step, and a step's way to try it comes after the buttons. The tour going
	// away hands focus on to the control after it.
	import { untrack } from 'svelte';
	import { hintNow, TOURS, tourText, type TourId } from '#lib/hints.ts';
	import { retireFrom, seenHints, stand } from '#lib/hints-client.svelte.ts';
	import { turnNow } from '#lib/turn.svelte.ts';
	import type { TourPool } from '#lib/hints/types.ts';

	let { id, when = true }: { id: TourId; when?: boolean } = $props();

	const wants = $derived(when && hintNow(seenHints(), [id]) === id);
	const stands = stand(() => wants);
	const shown = $derived(stands());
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
	/** Escape closes it from inside it, or from nowhere in particular (the page just opened). */
	function keydown(e: KeyboardEvent) {
		if (!shown || e.key !== 'Escape' || e.defaultPrevented) return;
		const at = e.target as Node | null;
		if (at !== document.body && at !== document.documentElement && !(at && box?.contains(at))) return;
		e.preventDefault();
		done();
	}
</script>

<svelte:window onkeydown={keydown} />

{#if shown}
	<section class="notice ob-hint tour" aria-labelledby="{uid}-t" data-tour={id} bind:this={box}>
		<span class="notice-text">
			<span class="tour-head meta"><strong id="{uid}-t">{tour.title}</strong> <span class="num">{at + 1} of {tour.steps.length}</span></span>
			<span class="tour-line" aria-live="polite">{tourText(id, at, turn)}</span>
		</span>
		<span class="notice-acts">
			<button type="button" class="quiet" class:held={at === 0} onclick={back}>Back</button>
			<button type="button" class="quiet" bind:this={forward} onclick={() => (last ? done() : at++)}>{last ? 'Got it' : 'Next'}</button>
			{#if !last}<button type="button" class="quiet" onclick={done} aria-label="Got it: close {tour.title}">Got it</button>{/if}
			{#if go}<a class="quiet" href={go.href}>{go.label}</a>{/if}
		</span>
	</section>
{/if}

<style>
	.tour .notice-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-tight);
	}
	/* Back keeps its room on the first step, so Next stays where it is. */
	.held {
		visibility: hidden;
	}
</style>
