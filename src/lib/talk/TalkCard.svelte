<script lang="ts">
	// What a thumb on the button covers, said over the bar: the words as they are understood, whether it hears yet, how
	// loud, and what ends it. The words are grey for as long as they may change. The finger may go to it from the button and
	// let go there, to change them itself.
	import type { Mode } from './talk.svelte.ts';

	let {
		mode,
		words,
		hands,
		loud,
		onedit,
		oncancel,
		card = $bindable()
	}: {
		mode: Mode;
		/** What it made of it so far. */
		words: string;
		/** No finger is on the button: a tap ends it, and it can be cancelled here. */
		hands: boolean;
		/** How loud it is now, 0 to 1. */
		loud: () => number;
		onedit: () => void;
		oncancel: () => void;
		/** Its element, to read. */
		card?: HTMLElement;
	} = $props();

	const hears = $derived(mode === 'hears' || mode === 'edit');
	const SAYS: Record<Mode, [string, string]> = {
		'': ['', ''],
		opening: ['One moment…', 'Talk when it turns blue'],
		hears: ['Talk now', 'Let go and it’s done. Slide up here to edit, sideways to cancel'],
		edit: ['Let go to edit', 'Or slide back and go on talking'],
		away: ['Let go to cancel', 'Or slide back and go on talking'],
		reading: ['Reading it…', 'Doing it…']
	};
	const now = $derived(SAYS[mode][0]);
	const then = $derived(hands ? 'Tap the microphone when you’re finished' : SAYS[mode][1]);
	/** The words take the first line's place once there are any; what sliding away does is said there all the same. What a
	    finger on the card does stands over them, where the finger isn't. */
	const line = $derived(mode === 'away' ? now : words || (mode === 'edit' ? '' : now));
	let box = $state<HTMLElement>();
	// The newest words are the ones to see.
	$effect(() => {
		void line;
		if (box) box.scrollTop = box.scrollHeight;
	});
	const BARS = [0.45, 0.75, 1, 0.75, 0.45];
	let meter = $state<HTMLElement>();
	$effect(() => {
		if (!hears) return;
		let frame = requestAnimationFrame(function draw() {
			meter?.style.setProperty('--loud', loud().toFixed(3));
			frame = requestAnimationFrame(draw);
		});
		return () => cancelAnimationFrame(frame);
	});
</script>

<section class="talk-card" class:hears class:edits={mode === 'edit'} class:settled={mode === 'reading'} aria-label="Talking" bind:this={card}>
	{#if mode === 'edit'}<p class="lets">{now}</p>{/if}
	{#if line}<p class="now" class:said={line === words} bind:this={box}>{line}</p>{/if}
	<p class="vh" role="status">{now}</p>
	<div class="foot">
		<span class="meter" aria-hidden="true" style:--loud="0" bind:this={meter}>{#each BARS as tall, i (i)}<i style:--tall={tall}></i>{/each}</span>
		<span class="meta">{then}</span>
		{#if hands}<button type="button" class="quiet" onclick={onedit}>Edit</button><button type="button" class="quiet" onclick={oncancel}>Cancel</button>{/if}
	</div>
</section>

<style>
	.talk-card {
		position: absolute;
		inset: auto 0 calc(100% + var(--dock-gap));
		display: grid;
		gap: var(--space-inline);
		padding: var(--space-group);
		padding-block-end: var(--space-inline);
		background: var(--surface-raised);
		color: var(--ink);
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
		box-shadow: var(--shadow-popover);
	}
	.talk-card.hears {
		border-color: var(--accent);
		outline: 1px solid var(--accent);
	}
	p {
		margin: 0;
	}
	.now {
		font-size: var(--font-size-section-title);
		color: var(--ink-muted);
	}
	.hears > .now {
		color: var(--ink);
		font-weight: 600;
	}
	/* Talking for longer: the end of it stays in sight. */
	.talk-card > .said {
		max-block-size: 5lh;
		overflow-y: auto;
		overflow-wrap: anywhere;
		color: var(--ink-muted);
		font-weight: 400;
	}
	/* They stay as they are now, or are about to be changed. */
	:is(.settled, .edits) > .said {
		color: var(--ink);
	}
	.talk-card.edits {
		outline-width: 3px;
	}
	.lets {
		color: var(--accent-ink);
		font-weight: 600;
	}
	.foot {
		display: flex;
		align-items: center;
		gap: var(--space-group);
		min-block-size: var(--target-touch);
	}
	.foot > .meta {
		flex: 1;
		min-inline-size: 0;
		color: var(--ink-muted);
	}
	.meter {
		flex: none;
		display: flex;
		align-items: center;
		gap: var(--space-tight);
		block-size: 24px;
		color: var(--line-control);
	}
	.hears .meter {
		color: var(--accent);
	}
	.meter > i {
		inline-size: 3px;
		block-size: 4px;
		border-radius: var(--radius-indicator);
		background: currentColor;
	}
	/* Each bar as tall as it is loud, the middle one most. */
	.hears .meter > i {
		block-size: calc(4px + 20px * var(--tall) * var(--loud));
	}
	@media (max-width: 23.24rem) {
		.talk-card {
			inset-inline: var(--space-group);
		}
	}
</style>
