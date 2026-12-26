<script lang="ts">
	// A calendar of days (W4): darker means more. For one habit, missed days are marked too.
	import { dayFormat } from '#lib/day-format.ts';
	import type { CardResult } from '../engine';
	import { longDate, step, value } from '../format';
	import { weekday } from '#lib/engine/dates.ts';

	let { r, onpick }: { r: CardResult; onpick?: (date: string) => void } = $props();

	// A grid in CSS, its cells sized from the card's width (--cell), so the server draws the calendar the browser keeps.
	// Only the readout's place, which waits for the pointer, uses the measured width.
	let w = $state(0);
	let hover = $state<{ date: string; v: number | null; status: string | null; x: number; y: number } | null>(null);
	const days = $derived(r.days ?? []);
	const lead = $derived(days.length ? weekday(days[0].date) : 0);
	const weeks = $derived(Math.ceil((lead + days.length) / 7));
	const max = $derived(Math.max(0, ...days.map((d) => d.value ?? 0)));
	const ROWS = ['M', '', 'W', '', 'F', '', ''];
	const monthName = dayFormat({ month: 'short' });
	const months = $derived(
		days
			.map((d, i) => ({ d, i }))
			.filter(({ d, i }) => d.date.endsWith('-01') || i === 0)
			.map(({ d, i }) => ({ col: Math.floor((lead + i) / 7), label: monthName(d.date) }))
			.filter((m, i, all) => i === 0 || m.col - all[i - 1].col >= 3)
	);

	/** The readout goes under the cell, kept inside the card. */
	function show(e: PointerEvent, d: { date: string; value: number | null; status: string | null }) {
		const cell = e.currentTarget as HTMLElement;
		hover = { date: d.date, v: d.value, status: d.status, x: cell.offsetLeft, y: cell.offsetTop + cell.offsetHeight + 4 };
	}
</script>

<div class="cal" bind:clientWidth={w}>
	<div class="grid" style:--weeks={Math.max(weeks, 1)} role="img" aria-label="Calendar of {days.length} days">
		{#each months as m (m.col)}
			<span class="month axis" style:grid-column={m.col + 2}>{m.label}</span>
		{/each}
		{#each ROWS as l, i (i)}
			{#if l}<span class="weekday axis" style:grid-row={i + 2}>{l}</span>{/if}
		{/each}
		{#each days as d, i (d.date)}
			{@const s = step(d.value, max)}
			<span
				class="c s{s}"
				class:missed={d.status === 'missed' && !s}
				class:future={d.status === 'future'}
				style:grid-column={Math.floor((lead + i) / 7) + 2}
				style:grid-row={((lead + i) % 7) + 2}
				role="button"
				tabindex="-1"
				aria-label="{longDate(d.date)}: {value(d.value, r.unit, r.kind)}{d.status ? `, ${d.status}` : ''}"
				onpointerenter={(e) => show(e, d)}
				onpointerleave={() => (hover = null)}
				onclick={() => onpick?.(d.date)}
				onkeydown={(e) => e.key === 'Enter' && onpick?.(d.date)}
			></span>
		{/each}
	</div>
	{#if hover}
		<div class="tip" style:left="{Math.min(hover.x, Math.max(w - 170, 0))}px" style:top="{hover.y}px" role="status">
			<strong>{value(hover.v, r.unit, r.kind)}</strong>
			<div class="muted">{longDate(hover.date)}{hover.status && hover.status !== 'done' ? ` · ${hover.status}` : ''}</div>
		</div>
	{/if}
	<div class="key muted" aria-hidden="true">
		Less {#each [0, 1, 2, 3, 4, 5] as s (s)}<i class="c s{s}"></i>{/each} More
		{#if days.some((d) => d.status === 'missed')}<span><i class="c missed"></i> Missed</span>{/if}
	</div>
</div>

<style>
	.cal {
		position: relative;
		overflow-x: auto;
		container-type: inline-size;
	}
	/* The days' labels, then a column a week: a cell is its share of the width less 2px apart, 6 to 28px. */
	.grid {
		--cell: clamp(6px, (100cqi - 24px) / var(--weeks) - 2px, 28px);
		display: grid;
		grid-template-columns: 20px repeat(var(--weeks), var(--cell));
		grid-template-rows: 14px repeat(7, var(--cell));
		gap: 2px;
		inline-size: max-content;
	}
	.axis {
		color: var(--ink-muted);
		font-size: var(--font-size-note);
		line-height: 1;
		white-space: nowrap;
	}
	.month {
		grid-row: 1;
		align-self: start;
		inline-size: 0; /* a month's name runs over the next weeks, which stay their width */
	}
	.weekday {
		grid-column: 1;
		align-self: end;
	}
	.c {
		background: var(--chart-grid);
		border-radius: var(--radius-indicator);
		cursor: pointer;
	}
	.c.s1 { background: var(--seq-1); }
	.c.s2 { background: var(--seq-2); }
	.c.s3 { background: var(--seq-3); }
	.c.s4 { background: var(--seq-4); }
	.c.s5 { background: var(--seq-5); }
	.c.missed {
		background: transparent;
		box-shadow: inset 0 0 0 var(--chosen-width) var(--danger);
	}
	.c.future {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--chart-grid);
	}
	@media (hover: hover) {
		.grid .c:hover {
			box-shadow: inset 0 0 0 1px var(--ink);
		}
	}
	.key {
		display: flex;
		align-items: center;
		gap: var(--space-tight);
		font-size: var(--font-size-note);
		margin-top: var(--space-tight);
	}
	.key i {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: var(--radius-indicator);
	}
	.key span {
		margin-left: var(--space-inline);
		display: inline-flex;
		align-items: center;
		gap: var(--space-tight);
	}
	.tip {
		position: absolute;
		pointer-events: none;
		background: var(--surface-raised);
		border: 1px solid var(--line);
		border-radius: var(--radius-control);
		padding: var(--space-inline);
		font-size: var(--font-size-chip);
		box-shadow: var(--shadow-tooltip);
		z-index: var(--z-raised);
		white-space: nowrap;
	}
</style>
