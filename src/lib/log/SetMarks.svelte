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
		/** `mark`: what stands over the bar in place of its number, for one that is no set of its own (a drop, a warm-up); `name` says it. */
		rows: { done: boolean; mark?: string; name?: string }[];
		/** The row that is open. */
		open: number | null;
		words?: { one: string; many: string };
		onopen: (row: number) => void;
		/** Adds a row at the end; none where the rows are the plan's. */
		onadd?: () => void;
	} = $props();
	/** The numbers of those that have one. */
	const numbers = $derived(rows.map((_, k) => rows.slice(0, k + 1).filter((r) => !r.mark).length));
</script>

<div class="lg-marks" role="group" aria-label={cap(words.many)}>
	{#each rows as r, k (k)}
		<button type="button" class="lg-mark num" class:done={r.done} aria-current={k === open ? 'step' : undefined} aria-label="{r.name ?? `${cap(words.one)} ${numbers[k]}`}{r.done ? ', done' : ''}" onclick={() => onopen(k)}>{r.mark ?? numbers[k]}</button>
	{/each}
	{#if onadd}<button type="button" class="lg-mark lg-mark-add" aria-label="Add a {words.one}" onclick={onadd}>+</button>{/if}
</div>
