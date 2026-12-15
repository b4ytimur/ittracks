<script lang="ts">
	// Private habits' passcode, asked on a layer of its own over the whole page (from a hidden row's name or ⋯, Show private
	// habits in a page's ⋯, or the band's Show them), on the page's own ground: a padlock in pixels, the title, and the passcode under them. Nothing on the page moves.
	// The layer fades in; each character typed lights a cell of the padlock; wrong, the cells turn red and the padlock
	// shakes; right, the shackle springs open, the layer lifts away as it fades, and the names on the page decode from their
	// scramble (decode.ts). Esc or Cancel closes it. A modal dialog: focus stays in it, and the page behind is out of reach.
	import { tick } from 'svelte';
	import PrivateAsk from './PrivateAsk.svelte';
	import { decodeNames } from '#lib/private/decode.ts';

	let { id, onclose }: { id?: string; onclose: () => void } = $props();
	const uid = $props.id();
	let dialog = $state<HTMLDialogElement>();
	/** ask: waiting for the passcode; wrong: shaking once; open: the shackle up; gone: lifting off the page. */
	let phase = $state<'ask' | 'wrong' | 'open' | 'gone'>('ask');
	/** Wrong tries: each draws the padlock afresh, so a second wrong try shakes too. */
	let tries = $state(0);
	/** Characters in the field: one cell each, eight at most. */
	let typed = $state(0);
	let opened = 0;

	/** The padlock's eight cells, two rows of four, in the 72 by 84 drawing. */
	const CELLS = [46, 62].flatMap((y) => [10, 24, 38, 52].map((x) => ({ x, y })));

	$effect(() => {
		if (dialog && !dialog.open) dialog.showModal();
	});

	const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	/** A duration token, in ms; none with reduced motion. */
	const lasts = (token: string) => (still() ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token)) || 0);
	const after = (ms: number) => new Promise((done) => setTimeout(done, ms));

	function type(count: number) {
		if (phase === 'open' || phase === 'gone') return; // the field empties once it is right: the cells stay lit
		typed = count;
		if (phase === 'wrong') phase = 'ask';
	}
	function wrong() {
		tries++;
		phase = 'wrong';
	}
	function right() {
		phase = 'open';
		opened = performance.now();
	}
	async function shown() {
		// The shackle has its moment, then the layer lifts away and the names decode under it.
		await after(Math.max(0, lasts('--duration-settle') - (performance.now() - opened)));
		await tick();
		void decodeNames();
		phase = 'gone';
		await after(lasts('--duration-pop'));
		dialog?.close();
	}
</script>

<dialog bind:this={dialog} {id} class="private-lock" data-phase={phase} aria-labelledby="{uid}-t" {onclose}>
	<div class="lock-body">
		{#key tries}<svg class="lock-big" width="72" height="84" viewBox="0 0 72 84" shape-rendering="crispEdges" aria-hidden="true"
				><path class="shackle" d="M24 0h24v6h-24zM18 6h6v6h-6zM48 6h6v6h-6zM18 12h6v24h-6zM48 12h6v24h-6z" /><rect
					class="case"
					x="4"
					y="36"
					width="64"
					height="46"
				/>{#each CELLS as c, i (i)}<rect class={['cell', i < typed && 'lit']} x={c.x} y={c.y} width="10" height="10" />{/each}</svg
			>{/key}
		<h2 class="card-title" id="{uid}-t">Show private habits</h2>
		<PrivateAsk lock cancel={() => dialog?.close()} ontype={type} onright={right} onwrong={wrong} onshown={shown} />
	</div>
</dialog>

<style>
	/* The whole window, on the page's own ground (its dots too), so the page is out of sight while the passcode is asked. */
	.private-lock {
		position: fixed;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		max-inline-size: none;
		max-block-size: none;
		margin: 0;
		padding: 0;
		border: 0;
		color: var(--ink);
		background-color: var(--surface-page);
		background-image: var(--ground-dots);
		background-size: var(--ground-pitch) var(--ground-pitch);
		transition:
			opacity var(--duration-pop) var(--ease-settle),
			transform var(--duration-pop) var(--ease-settle);
	}
	.private-lock::backdrop {
		background: transparent;
	}
	.private-lock[data-phase='gone'] {
		opacity: 0;
	}
	/* High on a phone's screen, so its keyboard leaves the field in view; in the middle of a wide one. */
	.lock-body {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-group);
		box-sizing: border-box;
		min-block-size: 100%;
		max-inline-size: 24rem;
		margin-inline: auto;
		padding: 16dvh var(--space-group) var(--space-group);
	}
	@media (min-width: 48rem) and (pointer: fine) {
		.lock-body {
			justify-content: center;
			padding-block: var(--space-group) 10dvh;
		}
	}
	.lock-body > :global(.private-ask) {
		align-self: stretch;
	}
	/* The padlock in pixels: an ink shackle and case, and a cell lit in ink for each character typed. */
	.lock-big {
		overflow: visible;
	}
	.shackle {
		fill: var(--ink);
		transform-box: fill-box;
		transform-origin: 100% 100%;
		transition: transform var(--duration-settle) var(--ease-settle);
	}
	.case {
		fill: var(--surface-sunken);
		stroke: var(--ink);
		stroke-width: 4;
	}
	.cell {
		fill: var(--line);
		transition: fill var(--duration-quick) var(--ease-standard);
	}
	.cell.lit {
		fill: var(--ink);
	}
	[data-phase='wrong'] .cell.lit {
		fill: var(--danger);
	}
	[data-phase='open'] .shackle,
	[data-phase='gone'] .shackle {
		transform: translateY(-12px) rotate(-12deg);
	}
	@media (prefers-reduced-motion: no-preference) {
		.private-lock {
			animation: lock-in var(--duration-pop) var(--ease-settle);
		}
		.private-lock[data-phase='gone'] {
			transform: translateY(calc(-1 * var(--ground-pitch)));
		}
		[data-phase='wrong'] .lock-big {
			animation: lock-shake var(--duration-pop) var(--ease-standard);
		}
	}
	@keyframes lock-in {
		from {
			opacity: 0;
		}
	}
	@keyframes lock-shake {
		20%,
		60% {
			transform: translateX(-6px);
		}
		40%,
		80% {
			transform: translateX(6px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.private-lock,
		.shackle,
		.cell {
			transition: none;
		}
	}
	@media (forced-colors: active) {
		.shackle,
		.cell.lit {
			fill: CanvasText;
		}
		.case {
			fill: Canvas;
			stroke: CanvasText;
		}
		.cell {
			fill: GrayText;
		}
	}
</style>
