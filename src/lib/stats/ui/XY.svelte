<script lang="ts">
	// Bars and lines over time (W2, W3), with the extras a card can ask for: stacked series,
	// a goal line or band (T7), the previous period (T6) and a rolling average (T9).
	// One bucket with several series (consistency per habit, sets per muscle) reads better
	// as labelled horizontal bars, so that case is drawn that way.
	import type { CardResult } from '../engine';
	import { niceTicks, seriesColor, tick, value } from '../format';

	let {
		r,
		chart,
		stacked = false,
		onpick
	}: { r: CardResult; chart: 'bars' | 'line'; stacked?: boolean; onpick?: (bucket: number, series: string | null) => void } = $props();

	// Drawn without measuring the card, so the server's chart is the one the browser keeps: the numbers' column is in
	// pixels (from the numbers themselves), and the plot takes the rest of the width, its marks placed by percentages
	// and CSS. Only the readout's place, which waits for the pointer, uses the measured width.
	let w = $state(0);
	let hover = $state<number | null>(null);
	const H = 180;
	const top = 10;
	const bottom = 22;
	/** Room for one date under the plot, in pixels. */
	const LABEL = 58;
	/** The plot's inset from the card's right edge, in pixels. */
	const RIGHT = 6;

	const n = $derived(r.buckets.length);
	const horizontal = $derived(chart === 'bars' && n === 1 && r.series.length > 1);
	const values = $derived(r.series.flatMap((s) => s.values).filter((v): v is number => v !== null));
	const sums = $derived(
		stacked ? r.buckets.map((_, i) => r.series.reduce((a, s) => a + Math.max(s.values[i] ?? 0, 0), 0)) : []
	);
	const extras = $derived(
		[...(r.previous ?? []), ...(r.rolling ?? []), r.goal?.min ?? null, r.goal?.max ?? null].filter((v): v is number => v !== null)
	);
	const ticks = $derived.by(() => {
		const all = [...(stacked ? sums : values), ...extras];
		if (!all.length) return [0, 1];
		let lo = Math.min(...all);
		const hi = Math.max(...all);
		if (chart === 'bars' || horizontal) lo = Math.min(0, lo);
		else if (lo > 0 && lo < hi * 0.4) lo = 0;
		else if (lo > 0) lo = lo - (hi - lo) * 0.15;
		return niceTicks(lo, hi);
	});
	const y0 = $derived(ticks[0]);
	const y1 = $derived(ticks[ticks.length - 1]);
	const maxTick = $derived(Math.max(...ticks.map(Math.abs)));
	const left = $derived(Math.max(...ticks.map((t) => tick(t, r.unit, r.kind, maxTick).length)) * 7 + 8); // a 12px (note) digit is about 7px wide
	const y = (v: number) => top + (1 - (v - y0) / (y1 - y0 || 1)) * (H - top - bottom);
	/** A bucket's middle, as a percentage of the plot's width. */
	const mid = (i: number) => ((i + 0.5) / Math.max(n, 1)) * 100;
	const groups = $derived(stacked ? 1 : r.series.length);

	/** A bar's top and height in pixels, and which end is rounded; its place and width across are CSS's (.bar). */
	function plainBar(v: number) {
		const base = y(Math.max(0, y0));
		const end = y(v);
		return { top: Math.min(base, end), height: Math.abs(end - base), round: true, down: end > base };
	}
	/** A stacked part: on the parts below it, a pixel apart, rounded only on the top part. */
	function stackedBar(si: number, i: number, v: number) {
		const below = r.series.slice(0, si).reduce((a, x) => a + Math.max(x.values[i] ?? 0, 0), 0);
		const isTop = r.series.slice(si + 1).every((x) => !(x.values[i] ?? 0));
		const base = y(below) - (si && below ? 1 : 0);
		const end = Math.min(y(below + Math.max(v, 0)) + (isTop ? 0 : 1), y(below) - 0.5);
		return { top: Math.min(base, end), height: Math.abs(end - base), round: isTop, down: end > base };
	}

	/** A line in bucket units across: drawn in a box of n by H stretched to the plot, with a stroke that keeps its width. */
	const linePath = (vals: (number | null)[]) =>
		vals
			.map((v, i) => (v === null ? null : `${i + 0.5},${y(v)}`))
			.filter(Boolean)
			.map((p, i) => `${i ? 'L' : 'M'}${p}`)
			.join('');

	// The dates under the plot: as many as fit LABEL apart, thinned by halves (every 2nd, 4th, 8th...), so whether a date
	// shows depends only on the plot's width and CSS decides it (.date). Date i shows once the plot is LABEL × ⌈n ÷ step⌉
	// wide, step being the largest power of two that divides i; the first date always shows.
	function dateAt(i: number): number {
		if (i === 0) return 0;
		let step = 1;
		while (i % (step * 2) === 0) step *= 2;
		return LABEL * Math.ceil(n / step);
	}
	const fmt = (v: number | null) => value(v, r.unit, r.kind);

	const readout = (i: number) =>
		`${r.buckets[i]?.label ?? ''}: ${r.series.map((s) => `${r.series.length > 1 ? `${s.label || 'All'} ` : ''}${fmt(s.values[i])}`).join(', ')}`;

	function move(e: PointerEvent) {
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const i = Math.floor(((e.clientX - rect.left) / (rect.width || 1)) * n);
		hover = i >= 0 && i < n ? i : null;
	}
	function key(e: KeyboardEvent) {
		if (e.key === 'ArrowRight') hover = Math.min(n - 1, (hover ?? -1) + 1);
		else if (e.key === 'ArrowLeft') hover = Math.max(0, (hover ?? n) - 1);
		else if ((e.key === 'Enter' || e.key === ' ') && hover !== null) onpick?.(hover, null);
		else return;
		e.preventDefault();
	}
	/** Where the readout sits, in pixels from the card's left: over the bucket, kept inside the card. */
	const tipAt = (i: number) => {
		const x = left + (Math.max(w - left - RIGHT, 40) * mid(i)) / 100;
		return Math.min(Math.max(x - 80, 0), Math.max(w - 170, 0));
	};

	const legend = $derived([
		...(r.series.length > 1 ? r.series.map((s, i) => ({ label: s.label || 'All', color: seriesColor(i, s.key), line: chart === 'line' })) : []),
		...(r.previous ? [{ label: 'Period before', color: 'var(--ink-muted)', line: true }] : []),
		...(r.rolling ? [{ label: 'Rolling average', color: 'var(--ink)', line: true }] : [])
	]);

	// Horizontal bars: one labelled row per series.
	const hMax = $derived(Math.max(...r.series.map((s) => s.values[0] ?? 0), r.goal?.max ?? r.goal?.min ?? 0, 0));
	const hMin = $derived(Math.min(...r.series.map((s) => s.values[0] ?? 0), 0));
</script>

{#if horizontal}
	<ul class="hbars">
		{#each r.series as s (s.key)}
			{@const v = s.values[0]}
			<li>
				<button type="button" class="hrow" onclick={() => onpick?.(0, s.key)} aria-label="Show the logs of {s.label}">
					<span class="hlabel">{s.label || 'All'}</span>
					<span class="htrack">
						{#if r.goal}
							{@const gx = ((r.goal.min - hMin) / (hMax - hMin || 1)) * 100}
							{#if r.goal.max !== null}
								{@const gx2 = ((r.goal.max - hMin) / (hMax - hMin || 1)) * 100}
								<span class="hband" style:left="{gx}%" style:width="{gx2 - gx}%"></span>
							{:else}
								<span class="hgoal" style:left="{gx}%"></span>
							{/if}
						{/if}
						<span
							class="hfill"
							class:other={s.key === 'other'}
							style:width="{(Math.max(v ?? 0, 0) / (hMax - hMin || 1)) * 100}%"
							style:margin-left="{(-hMin / (hMax - hMin || 1)) * 100}%"
						></span>
					</span>
					<span class="hvalue">{fmt(v)}</span>
				</button>
			</li>
		{/each}
	</ul>
	{#if r.goal}
		<p class="muted note">
			{r.goal.max !== null ? `Goal: ${fmt(r.goal.min)} to ${fmt(r.goal.max)}` : `Goal: ${fmt(r.goal.min)}`}
		</p>
	{/if}
{:else}
	{#if legend.length}
		<ul class="legend" aria-label="Legend">
			{#each legend as l (l.label)}
				<li><i class:line={l.line} style:background={l.color}></i>{l.label}</li>
			{/each}
		</ul>
	{/if}
	<div class="wrap" bind:clientWidth={w} style:height="{H}px">
		<svg class="numbers" width={left} height={H} aria-hidden="true">
			{#each ticks as t (t)}
				<text x={left - 6} y={y(t) + 4} text-anchor="end" class="axis">{tick(t, r.unit, r.kind, maxTick)}</text>
			{/each}
		</svg>
		<div
			class="plot"
			style:left="{left}px"
			style:right="{RIGHT}px"
			style:--n={Math.max(n, 1)}
			style:--groups={groups}
			role="slider"
			aria-roledescription="chart"
			tabindex="0"
			aria-label="{chart === 'line' ? 'Line' : 'Bar'} chart. Use the arrow keys to read each value."
			aria-valuemin={0}
			aria-valuemax={Math.max(n - 1, 0)}
			aria-valuenow={hover ?? 0}
			aria-valuetext={hover !== null ? readout(hover) : 'Nothing selected'}
			onpointermove={move}
			onpointerleave={() => (hover = null)}
			onclick={() => hover !== null && onpick?.(hover, null)}
			onkeydown={key}
		>
			<svg width="100%" height={H} aria-hidden="true">
				{#each ticks as t (t)}
					<line x1="0" x2="100%" y1={y(t)} y2={y(t)} class="grid" class:zero={t === 0} />
				{/each}

				{#if r.goal}
					{#if r.goal.max !== null}
						<rect x="0" width="100%" y={y(r.goal.max)} height={Math.max(0, y(r.goal.min) - y(r.goal.max))} class="band" />
					{/if}
					<line x1="0" x2="100%" y1={y(r.goal.min)} y2={y(r.goal.min)} class="goal" />
					<text x="100%" y={y(r.goal.max ?? r.goal.min) - 4} text-anchor="end" class="axis">
						Goal {r.goal.max !== null ? `${fmt(r.goal.min)} to ${fmt(r.goal.max)}` : fmt(r.goal.min)}
					</text>
				{/if}

				{#if hover !== null}
					<rect x="{(hover / n) * 100}%" width="{100 / n}%" y={top} height={H - top - bottom} class="hover" />
				{/if}
			</svg>

			{#if chart === 'bars'}
				<div class="bars" aria-hidden="true">
					{#each r.series as s, si (s.key)}
						{#each s.values as v, i (i)}
							{#if v !== null && v !== 0}
								{@const b = stacked ? stackedBar(si, i, v) : plainBar(v)}
								<i
									class="bar"
									class:round={b.round}
									class:down={b.down}
									style:--i={i}
									style:--s={stacked ? 0 : si}
									style:top="{b.top}px"
									style:height="{b.height}px"
									style:background={seriesColor(si, s.key, r.series.length)}
								></i>
							{/if}
						{/each}
					{/each}
				</div>
			{/if}

			<svg width="100%" height={H} aria-hidden="true">
				{#if chart === 'line' || r.previous || r.rolling}
					<svg width="100%" height={H} viewBox="0 0 {Math.max(n, 1)} {H}" preserveAspectRatio="none">
						{#if chart === 'line'}
							{#each r.series as s, si (s.key)}
								<path d={linePath(s.values)} class="line" stroke={seriesColor(si, s.key, r.series.length)} vector-effect="non-scaling-stroke" />
							{/each}
						{/if}
						{#if r.previous}
							<path d={linePath(r.previous)} class="line previous" vector-effect="non-scaling-stroke" />
						{/if}
						{#if r.rolling}
							<path d={linePath(r.rolling)} class="line rolling" vector-effect="non-scaling-stroke" />
						{/if}
					</svg>
				{/if}
				{#if chart === 'line'}
					{#each r.series as s, si (s.key)}
						{#each s.values as v, i (i)}
							{#if v !== null && (n <= 40 || i === s.values.length - 1 || hover === i)}
								<circle cx="{mid(i)}%" cy={y(v)} r="4" fill={seriesColor(si, s.key, r.series.length)} class="dot" />
							{/if}
						{/each}
					{/each}
				{/if}

				{#each r.buckets as b, i (b.key)}
					<text x="{mid(i)}%" y={H - 6} text-anchor="middle" class="axis date" style:--at="{dateAt(i)}px">{b.label}</text>
				{/each}
			</svg>
		</div>
		{#if hover !== null && r.buckets[hover]}
			{@const b = r.buckets[hover]}
			<div class="tip" style:left="{tipAt(hover)}px" role="status">
				<div class="muted">{b.from === b.to ? b.label : `${b.label} – ${b.to.slice(5).replace('-', '/')}`}</div>
				{#each r.series as s, si (s.key)}
					<div class="tiprow">
						<i style:background={seriesColor(si, s.key, r.series.length)}></i><strong>{fmt(s.values[hover])}</strong>
						{#if r.series.length > 1}<span class="muted">{s.label || 'All'}</span>{/if}
					</div>
				{/each}
				{#if stacked && r.series.length > 1}
					<div class="tiprow"><i></i><strong>{fmt(sums[hover])}</strong><span class="muted">Total</span></div>
				{/if}
				{#if r.previous}
					<div class="tiprow"><i style:background="var(--ink-muted)"></i><strong>{fmt(r.previous[hover])}</strong><span class="muted">Period before</span></div>
				{/if}
				{#if r.rolling}
					<div class="tiprow"><i style:background="var(--ink)"></i><strong>{fmt(r.rolling[hover])}</strong><span class="muted">Rolling average</span></div>
				{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.wrap {
		position: relative;
		width: 100%;
	}
	svg {
		display: block;
		overflow: visible;
	}
	.numbers {
		position: absolute;
		inset-block-start: 0;
		inset-inline-start: 0;
	}
	/* The plot: everything right of the numbers. Its width is the container the dates are shown by (.date). */
	.plot {
		position: absolute;
		inset-block: 0;
		min-width: 40px;
		container-type: inline-size;
		touch-action: pan-y;
		cursor: pointer;
		/* A bar's width: its share of the bucket, 2px apart, at most 24px; and its slot, the bar and the gap after it. */
		--bar: clamp(1px, 100% / var(--n) / var(--groups) - 2px, 24px);
		--slot: calc(var(--bar) + 2px);
	}
	.plot > svg {
		position: absolute;
		inset: 0;
	}
	/* Base's focus ring, with corners. */
	.plot:focus-visible {
		border-radius: var(--radius-mark);
	}
	.bars {
		position: absolute;
		inset: 0;
	}
	/* In the bucket's middle, less half its group of bars, then this series' place in the group. */
	.bar {
		position: absolute;
		width: var(--bar);
		left: calc((var(--i) + 0.5) * 100% / var(--n) - (var(--groups) * var(--slot) - 2px) / 2 + var(--s) * var(--slot));
	}
	/* The data end is rounded, the base square. */
	.bar.round {
		border-radius: var(--radius-mark) var(--radius-mark) 0 0;
	}
	.bar.round.down {
		border-radius: 0 0 var(--radius-mark) var(--radius-mark);
	}
	/* A date takes no room until the plot is --at wide (dateAt): a size of 0 below that, the note's size from there. */
	.axis.date {
		font-size: clamp(0px, calc((100cqi - var(--at) + 1px) * 1000), var(--font-size-note));
	}
	.grid {
		stroke: var(--chart-grid);
		stroke-width: 1;
	}
	.grid.zero {
		stroke: var(--line);
	}
	.axis {
		fill: var(--ink-muted);
		font-size: var(--font-size-note);
	}
	.hover {
		fill: var(--ink);
		opacity: 0.05;
	}
	.line {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.previous {
		stroke: var(--ink-muted);
		stroke-width: 1.5;
		opacity: 0.8;
	}
	.rolling {
		stroke: var(--ink);
		opacity: 0.6;
	}
	.dot {
		stroke: var(--surface-raised);
		stroke-width: 2;
	}
	.goal {
		stroke: var(--good);
		stroke-width: 1;
	}
	.band {
		fill: var(--good);
		opacity: 0.1;
	}
	.legend {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-tight) var(--space-group);
		padding: 0;
		margin: 0 0 var(--space-inline);
		font-size: var(--font-size-chip);
		color: var(--ink-muted);
	}
	.legend i {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: var(--radius-indicator);
		margin-right: var(--space-tight);
		vertical-align: -1px;
	}
	.legend i.line {
		height: 2px;
		width: 14px;
		vertical-align: 3px;
	}
	.tip {
		position: absolute;
		top: 0;
		width: 170px;
		pointer-events: none;
		background: var(--surface-raised);
		border: 1px solid var(--line);
		border-radius: var(--radius-control);
		padding: var(--space-inline);
		font-size: var(--font-size-chip);
		box-shadow: var(--shadow-tooltip);
		z-index: var(--z-raised);
	}
	.tiprow {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
	}
	.tiprow i {
		width: 10px;
		height: 2px;
		flex: none;
	}
	.tiprow .muted {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hbars {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.hrow {
		display: grid;
		grid-template-columns: minmax(4rem, 34%) 1fr auto;
		align-items: center;
		gap: var(--space-inline);
		width: 100%;
		border: none;
		background: none;
		padding: var(--space-tight) 0;
		text-align: left;
		font-size: var(--font-size-meta);
	}
	/* The bars touch, so Button's grown touch area would take the next bar's taps: each bar is its own target. */
	.hrow::before {
		content: none;
	}
	@media (max-width: 40rem) {
		.hrow {
			min-height: var(--target-touch);
		}
	}
	@media (hover: hover) {
		.hrow:hover .htrack {
			background: var(--chart-grid);
		}
	}
	.hlabel {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.htrack {
		position: relative;
		height: 14px;
		border-radius: var(--radius-mark);
	}
	.hfill {
		display: block;
		height: 100%;
		border-radius: 0 var(--radius-mark) var(--radius-mark) 0;
		background: var(--accent);
		min-width: 2px;
	}
	.hfill.other {
		background: var(--ink-muted);
	}
	.hgoal {
		position: absolute;
		inset-block: calc(-1 * var(--space-tight)); /* through the row's padding */
		width: 1px;
		background: var(--good);
	}
	.hband {
		position: absolute;
		inset-block: calc(-1 * var(--space-tight)); /* through the row's padding */
		background: var(--good);
		opacity: 0.12;
	}
	.hvalue {
		font-variant-numeric: tabular-nums;
		min-width: 3.5rem;
		text-align: right;
	}
	.note {
		margin: var(--space-tight) 0 0;
	}
</style>
