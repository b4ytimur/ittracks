<script lang="ts">
	// How a Task goes, at a glance: one or two large figures over a small picture of its last times (task-goes.ts). It is a
	// picture, read as one: the charts themselves are in a part of their own under it.
	import type { TaskGoes } from './task-goes.ts';

	let { figures, picture }: TaskGoes = $props();

	/** One with two units (2 h 20 min) takes them all a size down, so each stays on its line. */
	const long = $derived(figures.some((f) => f.value.length > 7));
	const WIDE = 320;
	const HIGH = 88;
	/** Room for a line's mark at the edge. */
	const EDGE = 5;
	const marks = $derived.by(() => {
		if (!picture) return [];
		const vs = picture.points.map((p) => p.value);
		const top = Math.max(...vs);
		// Bars stand on nothing; a line fills the height between its lowest and its highest, and is level when they are one.
		if (picture.kind === 'bars') return vs.map((v, i) => ({ x: (i * WIDE) / vs.length, y: HIGH - (Math.max(v, 0) / (top || 1)) * HIGH }));
		const low = Math.min(...vs);
		return vs.map((v, i) => ({ x: EDGE + (i * (WIDE - 2 * EDGE)) / (vs.length - 1), y: top === low ? HIGH / 2 : HIGH - EDGE - ((v - low) / (top - low)) * (HIGH - 2 * EDGE) }));
	});
</script>

<section class="card goes" aria-label="How it goes">
	{#if figures.length}
		<div class="goes-figures" data-long={long || undefined}>
			{#each figures as f (f.name)}<p><span class="num goes-figure">{f.value}</span> <span class="meta">{f.name}</span></p>{/each}
		</div>
	{/if}
	{#if picture}
		<div class="goes-line" role="img" aria-label={picture.says}>
			<svg viewBox="0 0 {WIDE} {HIGH}" aria-hidden="true">
				{#if picture.kind === 'line'}
					<polyline points={marks.map((m) => `${m.x},${m.y}`).join(' ')} />
					{#each marks as m, i (i)}<circle cx={m.x} cy={m.y} r="4" />{/each}
				{:else}
					{#each marks as m, i (i)}<rect x={m.x + 2} y={m.y} width={WIDE / marks.length - 4} height={HIGH - m.y} rx="2" />{/each}
				{/if}
			</svg>
			<p class="meta num"><span>{picture.points[0].label}</span><span>{picture.name}</span><span>{picture.points.at(-1)?.label}</span></p>
		</div>
	{/if}
</section>
