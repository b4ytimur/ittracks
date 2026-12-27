<script lang="ts">
	// A habit's On Today line, on its Stats tab: which number Today shows for it, as a ruled word that opens the choices
	// (the usual number, the numbers its fields make, its cards that can be one number), as a card's sentence words do.
	import type { TodayChoice } from '../habit-tab';

	let { habit, choices, value, onpick }: { habit: string; choices: TodayChoice[]; value: string; onpick: (choice: TodayChoice) => void } = $props();

	const shown = $derived(choices.find((c) => c.value === value)?.label ?? 'the usual number');
</script>

<p class="today-number meta">
	<span>On Today</span>
	<label class="word"
		><span class="vh">The number Today shows for {habit}</span><span class="shown" aria-hidden="true">{shown}</span><select
			{value}
			onchange={(e) => {
				const c = choices.find((x) => x.value === e.currentTarget.value);
				// The word shows what Today shows: it moves once the change is saved, and stays if it isn't.
				e.currentTarget.value = value;
				if (c) onpick(c);
			}}>{#each choices as c (c.value)}<option value={c.value}>{c.label}</option>{/each}</select
		></label
	>
</p>

<style>
	.today-number {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-tight);
		margin: 0 0 var(--space-group);
		color: var(--ink-muted);
	}
	/* The word stands as text; the control lies over it, as wide as it is (Sentence's words). */
	.word {
		position: relative;
		display: inline-flex;
		align-items: center;
		min-height: var(--target-min);
		max-width: 100%;
		margin: 0;
		color: var(--ink);
		font-size: inherit;
	}
	.shown {
		border-bottom: 1px dashed var(--line-control);
		overflow-wrap: anywhere;
	}
	.word select {
		position: absolute;
		inset: 0;
		width: 100%;
		min-height: 0;
		margin: 0;
		padding: 0;
		opacity: 0;
		cursor: pointer;
	}
	.word:has(select:focus-visible) {
		outline: var(--focus-width) solid var(--focus-ring);
		outline-offset: var(--focus-width);
		border-radius: var(--radius-mark);
	}
	/* On a phone the word is as tall as a thumb needs, and the line keeps its height. */
	@media (max-width: 39.99rem) {
		.word {
			min-height: var(--target-touch);
			margin-block: calc((var(--target-min) - var(--target-touch)) / 2);
			min-width: var(--target-touch);
		}
	}
	@media (hover: hover) {
		.word:hover .shown {
			border-bottom-color: var(--ink);
		}
	}
</style>
