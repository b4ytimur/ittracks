<script lang="ts">
	// A tour: a few one-line steps for a page that is new to someone, one step at a time in a Notice, with Back, Next
	// and Got it. It stands until its last step is read or Got it is pressed, then never again (src/lib/hints.ts); a
	// step can offer a way to try it now. Its words are chosen as it appears and stay while it stands.
	import { untrack } from 'svelte';
	import { hintNow, TOURS, tourText, type TourId } from '#lib/hints.ts';
	import { retireHint, seenHints } from '#lib/hints-client.svelte.ts';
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
</script>

{#if shown}
	<section class="notice ob-hint tour" aria-labelledby="{uid}-t" data-tour={id}>
		<span class="notice-text">
			<span class="tour-head meta"><strong id="{uid}-t">{tour.title}</strong> <span class="num">{at + 1} of {tour.steps.length}</span></span>
			<span class="tour-line" aria-live="polite">{tourText(id, at, turn)}</span>
		</span>
		<span class="notice-acts">
			{#if go}<a class="quiet" href={go.href}>{go.label}</a>{/if}
			{#if at > 0}<button type="button" class="quiet" onclick={() => at--}>Back</button>{/if}
			{#if last}<button type="button" class="quiet" onclick={() => retireHint(id)}>Got it</button>
			{:else}<button type="button" class="quiet" onclick={() => at++}>Next</button><button type="button" class="quiet" onclick={() => retireHint(id)} aria-label="Got it: close {tour.title}">Got it</button>{/if}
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
