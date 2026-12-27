<script lang="ts">
	// A page to print: on the left what goes on paper, beside it (above it on a phone) the dates, the habits and whether
	// notes go along. What is picked stands in the address, so the page keeps it. Printing is the browser's own, which
	// also saves it as a PDF.
	import { goto } from '$app/navigation';
	import PrintPage from '#lib/print/PrintPage.svelte';
	import { printHref } from '#lib/print/print.ts';
	import { addDays } from '#lib/engine/dates.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';

	let { data } = $props();

	let picked = $derived(data.picked);
	let from = $derived(data.from);
	let to = $derived(data.to);
	let notes = $derived(data.notes);
	let dated = $derived(data.dated);

	const show = () => void goto(printHref({ habits: picked, ...(dated ? { from, to } : {}), notes }), { replaceState: true, reset: false });
	function pick(id: string, on: boolean) {
		picked = on ? [...picked, id] : picked.filter((x) => x !== id);
		show();
	}
	/** A date box is empty while it is being typed in: the page waits for a whole date. */
	function setDates() {
		if (!from || !to) return;
		dated = true;
		show();
	}
	const spans = [
		{ label: 'Last 30 days', days: 30 },
		{ label: 'Last 90 days', days: 90 }
	];
	function setSpan(days: number) {
		[from, to, dated] = [addDays(data.today, 1 - days), data.today, days !== 30];
		show();
	}
	const [active, archived] = $derived([data.habits.filter((h) => !h.archived), data.habits.filter((h) => h.archived)]);
</script>

<svelte:head><title>A page to print · ittracks</title></svelte:head>

<TitleLine title="A page to print" back={{ href: '/history', label: 'History' }} hint="What was logged for the habits you pick, by day. Print it, or save it as a PDF." />

{#snippet row(h: (typeof data.habits)[number])}
	<li class="in-{Math.min(h.depth, 3)}"><label class="check"><input type="checkbox" class="pick" checked={picked.includes(h.id)} onchange={(e) => pick(h.id, e.currentTarget.checked)} /> {h.name}</label></li>
{/snippet}

<div class="page-cols">
	<aside class="page-side no-print" aria-label="What goes on the page">
		<form class="card" onsubmit={(e) => e.preventDefault()}>
			<fieldset class="field-group">
				<legend class="card-title">Dates</legend>
				<div class="dates">
					<label>From <input class="w-text" type="date" max={data.today} bind:value={from} onchange={setDates} /></label>
					<label>To <input class="w-text" type="date" max={data.today} bind:value={to} onchange={setDates} /></label>
				</div>
				<div class="chips">
					{#each spans as s (s.days)}<button type="button" class="toggle" aria-pressed={to === data.today && from === addDays(data.today, 1 - s.days)} onclick={() => setSpan(s.days)}>{s.label}</button>{/each}
				</div>
			</fieldset>
			<fieldset class="field-group">
				<legend class="card-title">Habits</legend>
				{#if data.habits.length}<ul>{#each active as h (h.id)}{@render row(h)}{/each}</ul>{:else}<p class="meta">You have no habits yet.</p>{/if}
				{#if archived.length}
					<details class="disclosure" open={archived.some((h) => picked.includes(h.id))}>
						<summary class="meta"><span class="chev" aria-hidden="true">›</span>{archived.length} archived</summary>
						<ul>{#each archived as h (h.id)}{@render row(h)}{/each}</ul>
					</details>
				{/if}
			</fieldset>
			<fieldset class="field-group">
				<legend class="card-title">Notes</legend>
				<label class="check"><input type="checkbox" class="pick" checked={notes} onchange={(e) => ((notes = e.currentTarget.checked), show())} /> The notes in their logs</label>
			</fieldset>
			{#if data.parts.length}<div><button type="button" class="primary" onclick={() => window.print()}>Print</button></div>{/if}
		</form>
	</aside>
	<div class="page-main">
		{#if data.parts.length}<PrintPage from={data.from} to={data.to} today={data.today} parts={data.parts} />
		{:else}<p class="empty-range">Pick a habit, and its page is here.</p>{/if}
	</div>
</div>

<style>
	form {
		display: grid;
		gap: var(--space-group);
		margin: 0;
	}
	fieldset {
		display: grid;
		gap: var(--space-inline);
	}
	.dates {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-inline) var(--space-group);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.in-1 {
		padding-inline-start: var(--space-indent);
	}
	.in-2 {
		padding-inline-start: calc(2 * var(--space-indent));
	}
	.in-3 {
		padding-inline-start: calc(3 * var(--space-indent));
	}
	/* What is picked comes first to read and to tab through; on a wide screen it stands beside the page all the same. */
	.page-main {
		margin-block-start: var(--space-group);
	}
	@media (min-width: 64rem) {
		.page-side {
			grid-column: 2;
			grid-row: 1;
		}
		.page-main {
			grid-column: 1;
			grid-row: 1;
			margin-block-start: 0;
		}
	}
</style>
