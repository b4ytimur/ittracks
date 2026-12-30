<script lang="ts">
	// What a thumb on the button covers, said over the bar: the words as they are understood, whether it hears yet, how
	// loud, and what ends it. The words are grey for as long as they may change. The finger may go to it from the button and
	// let go there: then they are typed in where they stand, over the phone's keyboard, until they are sent.
	import { watchKeyboard, type Over } from '#lib/ui/keyboard.ts';
	import type { Mode } from './talk.svelte.ts';

	let {
		mode,
		words,
		hands,
		problem = '',
		loud,
		onedit,
		onwrite,
		onsend,
		oncancel,
		card = $bindable(),
		box = $bindable()
	}: {
		mode: Mode;
		/** What it made of it so far. */
		words: string;
		/** No finger is on the button: a tap ends it, and it can be cancelled here. */
		hands: boolean;
		/** Why they stand there to be changed. */
		problem?: string;
		/** How loud it is now, 0 to 1. */
		loud: () => number;
		onedit: () => void;
		/** Every change to them. */
		onwrite: (words: string) => void;
		onsend: () => void;
		oncancel: () => void;
		/** Its element, to read. */
		card?: HTMLElement;
		/** Where the words are typed, to read. */
		box?: HTMLTextAreaElement;
	} = $props();

	const hears = $derived(mode === 'hears' || mode === 'edit');
	const SAYS: Record<Mode, [string, string]> = {
		'': ['', ''],
		opening: ['One moment…', 'Talk when it turns blue'],
		hears: ['Talk now', 'Let go and it’s done. Slide up here to edit, sideways to cancel'],
		edit: ['Let go to edit', 'Or slide back and go on talking'],
		away: ['Let go to cancel', 'Or slide back and go on talking'],
		writes: ['Change what you said', ''],
		reading: ['Reading it…', 'Doing it…']
	};
	const now = $derived(SAYS[mode][0]);
	const then = $derived(hands ? 'Tap the microphone when you’re finished' : SAYS[mode][1]);
	/** The words take the first line's place once there are any; what sliding away does is said there all the same. What a
	    finger on the card does stands over them, where the finger isn't. */
	const line = $derived(mode === 'away' ? now : words || (mode === 'edit' ? '' : now));
	let said = $state<HTMLElement>();
	// The newest words are the ones to see.
	$effect(() => {
		void line;
		if (said) said.scrollTop = said.scrollHeight;
	});
	const writes = $derived(mode === 'writes');
	let keys = $state<Over | null>(null);
	/** How far over the foot of the screen the bar begins, which it stands on otherwise. */
	let bar = $state(0);
	$effect(() => {
		if (!writes) return;
		const off = watchKeyboard((k) => {
			keys = k;
			bar = window.innerHeight - (card?.offsetParent?.getBoundingClientRect().top ?? window.innerHeight);
		});
		return () => {
			off();
			keys = null;
		};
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

<section
	class="talk-card"
	class:hears
	class:edits={mode === 'edit'}
	class:settled={mode === 'reading'}
	class:writes
	aria-label={writes ? now : 'Talking'}
	style:--keys={keys ? `${keys.covers}px` : null}
	style:--room={keys ? `${keys.room}px` : null}
	style:--bar="{bar}px"
	bind:this={card}
>
	{#if mode === 'edit'}<p class="lets">{now}</p>{/if}
	{#if writes}
		<textarea
			class="now said"
			rows="1"
			enterkeyhint="send"
			aria-label="What you said"
			bind:this={box}
			bind:value={() => words, onwrite}
			onkeydown={(e) => {
				if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
				e.preventDefault();
				onsend();
			}}
		></textarea>
		{#if problem}<p class="notice" role="alert">{problem}</p>{/if}
	{:else if line}<p class="now" class:said={line === words} bind:this={said}>{line}</p>{/if}
	<p class="vh" role="status">{now}</p>
	{#if writes}
		<div class="foot">
			<button type="button" class="primary" disabled={!words.trim()} onclick={onsend}>Send</button>
			<button type="button" class="quiet" onclick={oncancel}>Cancel</button>
		</div>
	{:else}
		<div class="foot">
			<span class="meter" aria-hidden="true" style:--loud="0" bind:this={meter}>{#each BARS as tall, i (i)}<i style:--tall={tall}></i>{/each}</span>
			<span class="meta">{then}</span>
			{#if hands}<button type="button" class="quiet" onclick={onedit}>Edit</button><button type="button" class="quiet" onclick={oncancel}>Cancel</button>{/if}
		</div>
	{/if}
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
	:is(.settled, .edits, .writes) > .said {
		color: var(--ink);
	}
	/* The words' own place and size, only that they can be typed in now. The card's edge says that they are. */
	textarea {
		display: block;
		inline-size: 100%;
		min-block-size: 0;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: none;
		box-shadow: none;
		outline: none;
		field-sizing: content;
		resize: none;
	}
	.writes {
		/* Over the keyboard as far as over the bar, which lies under it. */
		translate: 0 calc(-1 * max(0px, var(--keys, 0px) - var(--bar)));
	}
	.talk-card.writes > .said {
		max-block-size: min(5lh, var(--room, 100vh) - 8rem);
	}
	.writes:focus-within {
		border-color: var(--accent);
		outline: 1px solid var(--accent);
	}
	.foot > .primary {
		flex: 1;
		min-block-size: var(--target-touch);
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
