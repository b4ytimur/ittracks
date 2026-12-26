<script lang="ts">
	// Twelve weeks as a line or as bars, on the app's tokens. The line starts at its lowest value, the bars at nothing.
	let { values, as, label, from, to }: { values: number[]; as: 'line' | 'bars'; label: string; from: string; to: string } = $props();

	const W = 460;
	const H = 170;
	const SIDE = 8;
	const BASE = H - 24;
	const lo = $derived(Math.min(...values));
	const hi = $derived(Math.max(...values));
	const points = $derived(values.map((v, i) => [SIDE + (i * (W - 2 * SIDE)) / (values.length - 1), 12 + (1 - (v - lo) / (hi - lo || 1)) * (H - 44)] as const));
	const path = $derived(points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''));
	const last = $derived(points[points.length - 1]);
	const step = $derived((W - 2 * SIDE) / values.length);
	const wide = $derived(Math.min(24, step - 6));
</script>

<svg viewBox="0 0 {W} {H}" role="img" aria-label={label}>
	<path d="M{SIDE} {BASE}H{W - SIDE}" class="ground" />
	{#if as === 'line'}
		<path d={path} class="line" />
		<circle cx={last[0]} cy={last[1]} r="4.5" />
	{:else}
		{#each values as v, i (i)}
			{@const tall = Math.max(3, (v / hi) * (H - 40))}
			<path d="M{SIDE + i * step + (step - wide) / 2} {BASE}v{3 - tall}q0-3 3-3h{wide - 6}q3 0 3 3v{tall - 3}z" class="bar" />
		{/each}
	{/if}
	<text x={SIDE} y={H - 6}>{from}</text>
	<text x={W - SIDE} y={H - 6} text-anchor="end">{to}</text>
</svg>

<style>
	svg { display: block; width: 100%; height: auto; overflow: visible; }
	text { font-size: 12.8px; fill: var(--ink-muted); }
	.ground { stroke: var(--line); }
	.line { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
	circle { fill: var(--accent); stroke: var(--surface-raised); stroke-width: 2; }
	.bar { fill: var(--accent); }
</style>
