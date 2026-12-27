<script lang="ts">
	// The sheet itself: the dates on top, then each habit with what was logged, a table by day where a log holds values,
	// lists of dates where it is only done or not. It reads the same on the screen and on paper; on paper the card
	// around it goes, a table's head comes again on each sheet, and a day is never cut in two.
	import { dayFormat } from '#lib/day-format.ts';
	import type { PrintPart } from './print.ts';

	let { from, to, today, parts }: { from: string; to: string; today: string; parts: PrintPart[] } = $props();

	const whole = dayFormat({ day: 'numeric', month: 'long', year: 'numeric' });
	const near = dayFormat({ weekday: 'short', day: 'numeric', month: 'short' });
	const dated = dayFormat({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
	/** The year stands with each day only where the dates reach into another. */
	const day = $derived(from.slice(0, 4) === to.slice(0, 4) ? near : dated);
</script>

<article class="card paper">
	<h2>{from === to ? whole(from) : `${whole(from)} to ${whole(to)}`}</h2>
	{#each parts as p (p.id)}
		{@const results = p.days.some((d) => d.result)}
		{@const notes = p.days.some((d) => d.note)}
		<section aria-labelledby="p-{p.id}">
			<h3 class="card-title" id="p-{p.id}">{p.name}</h3>
			<p class="meta">{[p.says, p.counts].filter(Boolean).join(' · ')}</p>
			{#if p.columns.length}
				<div class="scroll">
					<table>
						<thead>
							<tr>
								<th scope="col">Day</th>
								{#each p.columns as c, i (i)}<th scope="col">{c}</th>{/each}
								{#if results}<th scope="col"><span class="vh">What became of it</span></th>{/if}
								{#if notes}<th scope="col">Note</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each p.days as d (d.date)}
								<tr>
									<th scope="row">{day(d.date)}</th>
									{#each p.columns as _, i (i)}<td>{d.cells[i] ?? ''}</td>{/each}
									{#if results}<td>{d.result}</td>{/if}
									{#if notes}<td class="words">{d.note}</td>{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{:else}
				{#each p.lists as l (l.name)}
					<div class="when-it-was">
						<h4>{l.name}</h4>
						{#if l.name === 'Notes'}
							<ul class="lines">{#each l.items as i, n (n)}<li><span class="when">{day(i.date)}</span> <span class="words">{i.more}</span></li>{/each}</ul>
						{:else}
							<ul class="dates">{#each l.items as i, n (n)}<li>{day(i.date)}{i.more ? ` (${i.more})` : ''}</li>{/each}</ul>
						{/if}
					</div>
				{/each}
			{/if}
		</section>
	{/each}
	<p class="meta foot">Made on {whole(today)} with ittracks</p>
</article>

<style>
	.paper {
		padding: var(--space-section);
	}
	h2 {
		margin: 0;
	}
	h3 {
		margin: var(--space-section) 0 0;
	}
	h4 {
		margin: 0;
		font-size: inherit;
		font-weight: 600;
	}
	.meta {
		margin: 0;
		color: var(--ink-muted);
	}
	/* A wide table moves in its own box on a phone, never the page. */
	.scroll {
		overflow-x: auto;
	}
	table {
		inline-size: 100%;
		margin-block-start: var(--space-inline);
		border-collapse: collapse;
		font-size: var(--font-size-meta);
		font-variant-numeric: tabular-nums;
	}
	th,
	td {
		padding: var(--space-tight) var(--space-inline);
		border-block-end: 1px solid var(--line);
		text-align: start;
		vertical-align: top;
	}
	:is(th, td):first-child {
		padding-inline-start: 0;
	}
	:is(th, td):last-child {
		padding-inline-end: 0;
	}
	tbody th {
		font-weight: 400;
		white-space: nowrap;
	}
	.words {
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	td.words {
		min-inline-size: 12em;
	}
	.when-it-was {
		margin-block-start: var(--space-inline);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.dates {
		display: flex;
		flex-wrap: wrap;
		column-gap: var(--space-group);
	}
	.when {
		color: var(--ink-muted);
	}
	.meta.foot {
		margin-block-start: var(--space-section);
	}
	@media print {
		.paper {
			padding: 0;
			border: 0;
		}
		.scroll {
			overflow: visible;
		}
		h2,
		h3,
		h3 + p,
		h4 {
			break-after: avoid;
		}
		tr,
		li {
			break-inside: avoid;
		}
	}
</style>
