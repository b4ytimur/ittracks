<script lang="ts">
	// The rows of a place (its sets, its rounds) as a line of marks, for a phone's sheet: a number over a bar each, the bar
	// filled once the row is done, and a + at the end that adds one. A tap on a mark opens that row.
	import { cap } from './run';

	let {
		rows,
		open,
		words = { one: 'set', many: 'sets' },
		onopen,
		onadd
	}: {
		rows: { done: boolean }[];
		/** The row that is open. */
		open: number | null;
		words?: { one: string; many: string };
		onopen: (row: number) => void;
		/** Adds a row at the end; none where the rows are the plan's. */
		onadd?: () => void;
	} = $props();
</script>

<div class="lg-marks" role="group" aria-label={cap(words.many)}>
	{#each rows as r, k (k)}
		<button type="button" class="lg-mark num" class:done={r.done} aria-current={k === open ? 'step' : undefined} aria-label="{cap(words.one)} {k + 1}{r.done ? ', done' : ''}" onclick={() => onopen(k)}>{k + 1}</button>
	{/each}
	{#if onadd}<button type="button" class="lg-mark lg-mark-add" aria-label="Add a {words.one}" onclick={onadd}>+</button>{/if}
</div>
