<script lang="ts">
	// Private habits' passcode, asked on a layer of its own over the whole page (from Show them, the band, or a hidden row's
	// ⋯): the app's padlock, large, and the passcode under it, on the page's own ground. Nothing on the page moves. Wrong,
	// the padlock shakes; right, its shackle opens, the layer fades and the names on the page decode from their scramble
	// (decode.ts). Esc or Cancel closes it. A modal dialog: focus stays in it, and the page behind is out of reach.
	import { tick } from 'svelte';
	import PrivateAsk from './PrivateAsk.svelte';
	import { decodeNames } from '#lib/private/decode.ts';

	let { id, onclose }: { id?: string; onclose: () => void } = $props();
	const uid = $props.id();
	let dialog = $state<HTMLDialogElement>();
	/** ask: waiting for the passcode; wrong: shaking once; open: the shackle up; gone: fading off the page. */
	let phase = $state<'ask' | 'wrong' | 'open' | 'gone'>('ask');
	/** Wrong tries: each draws the padlock afresh, so a second wrong try shakes too. */
	let tries = $state(0);

	$effect(() => {
		if (dialog && !dialog.open) dialog.showModal();
	});

	function wrong() {
		tries++;
		phase = 'wrong';
	}
	async function shown() {
		// The page has its names by now: they decode while the layer fades over them.
		await tick();
		void decodeNames();
		phase = 'gone';
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		setTimeout(() => dialog?.close(), still ? 0 : 250);
	}
</script>

<dialog bind:this={dialog} {id} class="private-lock" data-phase={phase} aria-labelledby="{uid}-t" {onclose}>
	<div class="lock-body">
		{#key tries}<svg class="lock-big" width="48" height="48" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"
			><rect x="3" y="7" width="10" height="7" rx="1.5" /><path class="shackle" d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg
			>{/key}
		<h2 class="card-title" id="{uid}-t">Show private habits</h2>
		<PrivateAsk cancel={() => dialog?.close()} onright={() => (phase = 'open')} onwrong={wrong} onshown={shown} />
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
		transition: opacity var(--duration-pop) var(--ease-standard);
	}
	.private-lock::backdrop {
		background: transparent;
	}
	.private-lock[data-phase='gone'] {
		opacity: 0;
	}
	/* High on the screen, so a phone's keyboard leaves it in view. */
	.lock-body {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-group);
		max-inline-size: 24rem;
		margin-inline: auto;
		padding: 16dvh var(--space-group) var(--space-group);
	}
	.lock-body > :global(.private-ask) {
		align-self: stretch;
	}
	.lock-big {
		color: var(--ink-muted);
	}
	.shackle {
		transform-box: view-box;
		transform-origin: 5.5px 7px;
		transition: transform var(--duration-settle) var(--ease-settle);
	}
	[data-phase='open'] .shackle,
	[data-phase='gone'] .shackle {
		transform: translateY(-1.5px) rotate(-18deg);
	}
	@media (prefers-reduced-motion: no-preference) {
		[data-phase='wrong'] .lock-big {
			animation: lock-shake var(--duration-pop) var(--ease-standard);
		}
	}
	@keyframes lock-shake {
		20%,
		60% {
			transform: translateX(-4px);
		}
		40%,
		80% {
			transform: translateX(4px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.private-lock,
		.shackle {
			transition: none;
		}
	}
</style>
