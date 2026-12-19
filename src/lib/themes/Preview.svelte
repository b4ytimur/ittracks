<script module lang="ts">
	export type Screen = 'today' | 'stats' | 'sheet';
</script>

<script lang="ts">
	// The theme editor's preview: Today, Stats or a sheet over Today, drawn, not working, in one mode of the theme being
	// edited, whatever the page around it is painted in. Its own <style> in the head sets every colour token on it
	// (previewCss), so what is inside is styled with the app's own tokens and takes the theme as the page would.
	import { previewCss } from './css.ts';
	import type { Mode, ThemeDef } from './model.ts';

	let { def, mode, screen, name }: { def: ThemeDef; mode: Mode; screen: Screen; name: string } = $props();

	const uid = $props.id();
	const css = $derived(previewCss(`[data-preview='${uid}']`, def, mode));
	const SAY: Record<Screen, string> = { today: 'Today', stats: 'Stats', sheet: 'a sheet over Today' };
	// Four weeks of days, each a step of the scale or none (0).
	const DAYS = [0, 2, 3, 1, 4, 5, 3, 2, 4, 5, 0, 3, 4, 1, 5, 4, 3, 2, 5, 4, 0, 3, 5, 4, 2, 1, 4, 5];
	const BARS: [string, number][] = [['Spanish', 82], ['Reading', 66], ['Run', 54], ['Piano', 47], ['Floss', 39], ['Stretch', 30], ['Journal', 22], ['Walk', 14]];
	const DOCK = ['Today', 'Habits', 'History', 'Stats', 'Settings'];
	/** The dust, held still: where each speck is (across, down, in %), its size and whether it is soft. */
	const SPECKS: [number, number, number, boolean][] = [[8, 22, 3, false], [86, 14, 2, false], [64, 41, 6, true], [18, 63, 2, false], [92, 58, 3, false], [41, 86, 7, true], [74, 79, 2, false], [5, 92, 3, false], [55, 8, 2, false]];
	/** The scale's steps by number, none first. */
	const SEQ = ['var(--surface-sunken)', 'var(--seq-1)', 'var(--seq-2)', 'var(--seq-3)', 'var(--seq-4)', 'var(--seq-5)'];
</script>

<svelte:head>{@html `<style data-preview-of="${uid}">${css}</style>`}</svelte:head>

<div class="pv-screen" data-preview={uid} role="img" aria-label="{name}, {mode}: {SAY[screen]}">
	<span class="pv-dust">{#each SPECKS as [x, y, size, soft], i (i)}<i class:pv-soft={soft} style:inset-inline-start="{x}%" style:inset-block-start="{y}%" style:inline-size="{size}px"></i>{/each}</span>
	{#if screen === 'stats'}
		{@render title('Stats', 'December · 8 habits')}
		<span class="pv-track"><span>Week</span><span class="pv-on">Month</span><span>Year</span></span>
		<span class="pv-mod pv-pad">
			<span class="pv-ct">Minutes by habit</span>
			<span class="pv-bars">
				{#each BARS as [n, w], i (n)}<span class="pv-bl">{n}</span><span class="pv-bt"><i style:inline-size="{w}%" style:background="var(--series-{i + 1})"></i></span>{/each}
			</span>
		</span>
		<span class="pv-mod pv-pad"><span class="pv-ct">Every day</span>{@render days()}</span>
		{@render dock('Stats')}
	{:else}
		{@render title('Today', '2 of 5 done')}
		<span class="pv-mod">
			<span class="pv-row"><span class="pv-tx"><span class="pv-n">Spanish</span><span class="pv-m"><b>Focusing</b> · 25 of 30 min</span></span><span class="pv-b pv-pri">Log</span></span>
			<span class="pv-row"
				><span class="pv-ok"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7"></path></svg></span><span class="pv-tx"
					><span class="pv-n">Floss</span><span class="pv-m">Done at 8:10</span></span
				></span
			>
			<span class="pv-row"><span class="pv-tx"><span class="pv-n">No sugar</span><span class="pv-m pv-warn">Slipped yesterday</span></span><span class="pv-b">Slipped</span></span>
		</span>
		<span class="pv-link">Show 2 more</span>
		<span class="pv-mod pv-pad">
			<span class="pv-ct">Four weeks</span>
			{@render days()}
			<span class="pv-leg">Less{#each [1, 2, 3, 4, 5] as q (q)}<i style:background={SEQ[q]}></i>{/each}More</span>
		</span>
		{#if screen === 'sheet'}
			<span class="pv-scrim"></span>
			<span class="pv-sheet">
				<span class="pv-handle"></span>
				<span class="pv-tx"><span class="pv-n pv-big">Spanish</span><span class="pv-m">25 of 30 min today</span></span>
				<span class="pv-said"><span class="pv-mark">!</span>Missed twice this week.</span>
				<span class="pv-items"><span class="pv-hover">Log the last 5 min</span><span class="pv-focus">Focus on this</span><span>Change the plan</span><span class="pv-danger">Delete Spanish</span></span>
				<span class="pv-acts"><span class="pv-b">Cancel</span><span class="pv-b pv-pri">Done</span></span>
			</span>
		{:else}
			<span class="pv-band">Logged 25 min of Spanish.<b>Undo</b></span>
			{@render dock('Today')}
		{/if}
	{/if}
</div>

{#snippet title(h: string, hint: string)}
	<span class="pv-title">{h}</span>
	<span class="pv-hint">{hint}</span>
{/snippet}
{#snippet days()}
	<span class="pv-days">{#each DAYS as q, i (i)}<i style:background={SEQ[q]}></i>{/each}</span>
{/snippet}
{#snippet dock(on: string)}
	<span class="pv-dock">{#each DOCK as d (d)}<span class:pv-on={d === on}>{d}</span>{/each}</span>
{/snippet}

<style>
	/* The screen: the ground as body paints it (dots, grain, the vignette over them), the words as the page has them. */
	.pv-screen {
		position: relative;
		display: grid;
		align-content: start;
		gap: var(--space-inline);
		block-size: 32rem;
		overflow: hidden;
		padding: var(--space-group);
		border: 1px solid var(--line-control);
		border-radius: var(--radius-card);
		background:
			var(--ground-vignette),
			var(--ground-dots) center top / var(--ground-pitch) var(--ground-pitch),
			var(--ground-grain) 0 0 / 256px 256px,
			var(--surface-page);
		color: var(--ink);
		font-size: var(--font-size-label);
		line-height: 1.4;
		user-select: none;
	}
	.pv-screen > *,
	.pv-screen span {
		display: block;
		min-inline-size: 0;
	}
	/* The dust, still, under everything on the screen, where the theme has it. */
	.pv-screen {
		isolation: isolate;
	}
	.pv-screen > .pv-dust {
		display: var(--ground-dust);
		position: absolute;
		inset: 0;
		z-index: -1;
	}
	.pv-dust > i {
		position: absolute;
		aspect-ratio: 1;
		border-radius: 50%;
		background: var(--ground-speck);
		opacity: var(--dust-high);
	}
	.pv-dust > i.pv-soft {
		background: radial-gradient(closest-side, var(--ground-speck), transparent);
		opacity: var(--dust-soft-high);
	}
	.pv-title {
		font-size: var(--font-size-page-title);
		font-weight: 700;
		line-height: 1.25;
	}
	.pv-hint,
	.pv-m,
	.pv-leg,
	.pv-bl {
		color: var(--ink-muted);
		font-size: var(--font-size-note);
	}
	.pv-hint {
		margin-block-start: calc(-1 * var(--space-inline));
	}
	/* A module: the card on the ground at mid, with its grain. */
	.pv-mod {
		padding-inline: var(--space-inline);
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
		background: var(--surface-grain) 0 0 / 256px 256px, var(--surface-raised);
		box-shadow: var(--shadow-float-mid);
	}
	.pv-pad {
		display: grid;
		gap: var(--space-inline);
		padding-block: var(--space-inline);
	}
	.pv-screen .pv-row {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		min-block-size: 2.75rem;
	}
	.pv-row + .pv-row {
		border-block-start: 1px solid var(--line);
	}
	.pv-tx {
		flex: 1;
	}
	.pv-n {
		font-weight: 600;
	}
	.pv-big {
		font-size: var(--font-size-section-title);
	}
	.pv-m {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.pv-m > b {
		color: var(--accent-ink);
	}
	.pv-warn {
		color: var(--warn);
	}
	.pv-screen .pv-b {
		flex: none;
		display: inline-flex;
		align-items: center;
		block-size: 1.75rem;
		padding-inline: var(--space-inline);
		border: 1px solid var(--line-control);
		border-radius: var(--radius-control);
		background: var(--surface-raised);
		font-size: var(--font-size-note);
		font-weight: 600;
	}
	.pv-screen .pv-pri {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--on-accent);
	}
	.pv-screen .pv-ok {
		flex: none;
		display: grid;
		place-items: center;
		inline-size: 1.25rem;
		block-size: 1.25rem;
		border: 1px solid var(--line-good);
		border-radius: var(--radius-pill);
		background: var(--good);
		color: var(--on-good);
	}
	.pv-ok > svg {
		inline-size: 0.7rem;
		block-size: 0.7rem;
	}
	.pv-link {
		color: var(--accent-ink);
		font-size: var(--font-size-note);
		text-decoration: underline;
	}
	.pv-ct {
		font-size: var(--font-size-note);
		font-weight: 600;
	}
	.pv-screen .pv-days {
		display: grid;
		grid-template-columns: repeat(14, minmax(0, 1fr));
		gap: var(--space-tight);
	}
	.pv-days > i {
		aspect-ratio: 1;
		border-radius: var(--radius-indicator);
	}
	.pv-screen .pv-leg {
		display: flex;
		align-items: center;
		gap: var(--space-tight);
	}
	.pv-leg > i {
		inline-size: 0.625rem;
		block-size: 0.625rem;
		border-radius: var(--radius-indicator);
	}
	.pv-screen .pv-track {
		display: inline-flex;
		justify-self: start;
		padding: var(--space-tight);
		border-radius: var(--radius-control);
		background: var(--surface-sunken);
	}
	.pv-track > span {
		padding-inline: var(--space-inline);
		border-radius: var(--radius-inset);
		font-size: var(--font-size-note);
		line-height: 2;
	}
	.pv-track > .pv-on {
		background: var(--surface-lifted);
		box-shadow: var(--shadow-tile);
		font-weight: 600;
	}
	.pv-screen .pv-bars {
		display: grid;
		grid-template-columns: 4rem minmax(0, 1fr);
		align-items: center;
		gap: var(--space-tight) var(--space-inline);
	}
	.pv-bt {
		block-size: 0.75rem;
		background-image: linear-gradient(to right, var(--chart-grid) 1px, transparent 1px);
		background-size: 25% 100%;
	}
	.pv-bt > i {
		display: block;
		block-size: 100%;
		border-radius: 0 var(--radius-indicator) var(--radius-indicator) 0;
	}
	.pv-screen .pv-band {
		position: absolute;
		inset-inline: var(--space-group);
		inset-block-end: calc(4 * var(--space-group));
		display: flex;
		gap: var(--space-inline);
		padding: var(--space-inline) var(--space-group);
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
		background: var(--surface-lifted);
		box-shadow: var(--shadow-float-high);
		font-size: var(--font-size-note);
	}
	.pv-band > b {
		margin-inline-start: auto;
		color: var(--accent-ink);
	}
	.pv-screen .pv-dock {
		position: absolute;
		inset-inline: var(--space-group);
		inset-block-end: var(--space-group);
		display: flex;
		justify-content: space-between;
		padding: var(--space-tight);
		border: 1px solid var(--line);
		border-radius: var(--radius-pill);
		background: var(--surface-raised);
		box-shadow: var(--shadow-float-high);
	}
	.pv-dock > span {
		padding-inline: var(--space-inline);
		border-radius: var(--radius-pill);
		color: var(--ink-muted);
		font-size: var(--font-size-note);
		line-height: 2.25;
	}
	.pv-dock > .pv-on {
		color: var(--ink);
		font-weight: 600;
		box-shadow: var(--chosen-shadow);
	}
	.pv-scrim {
		position: absolute;
		inset: 0;
		background: var(--scrim);
	}
	.pv-screen .pv-sheet {
		position: absolute;
		inset-inline: 0;
		inset-block-end: 0;
		display: grid;
		gap: var(--space-inline);
		padding: var(--space-inline) var(--space-group) var(--space-group);
		border-radius: var(--radius-card) var(--radius-card) 0 0;
		background: var(--surface-lifted);
		box-shadow: var(--shadow-lifted);
	}
	.pv-handle {
		justify-self: center;
		inline-size: 2.25rem;
		block-size: 0.25rem;
		border-radius: var(--radius-indicator);
		background: var(--line-control);
	}
	.pv-screen .pv-said {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		color: var(--warn);
		font-size: var(--font-size-note);
		font-weight: 600;
	}
	.pv-screen .pv-mark {
		display: grid;
		place-items: center;
		inline-size: 1rem;
		block-size: 1rem;
		border: 2px solid currentColor;
		border-radius: var(--radius-pill);
		font-size: var(--font-size-note);
		line-height: 1;
	}
	.pv-screen .pv-items {
		display: grid;
		padding: var(--space-tight);
		border: 1px solid var(--line-inset);
		border-radius: var(--radius-card);
	}
	.pv-items > span {
		padding-inline: var(--space-inline);
		border-radius: var(--radius-inset);
		line-height: 2.5;
	}
	.pv-items > .pv-hover {
		background: var(--surface-hover);
	}
	.pv-items > .pv-focus {
		outline: var(--focus-width) solid var(--focus-ring);
		outline-offset: calc(-1 * var(--focus-width));
	}
	.pv-items > .pv-danger {
		color: var(--danger);
	}
	.pv-screen .pv-acts {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-inline);
	}
	/* A phone's preview is short: the band would cover what it shows. */
	@media (max-width: 63.999rem) {
		.pv-screen {
			block-size: 21rem;
		}
		.pv-screen .pv-band {
			display: none;
		}
	}
	@media (forced-colors: active) {
		.pv-screen {
			forced-color-adjust: none;
		}
	}
</style>
