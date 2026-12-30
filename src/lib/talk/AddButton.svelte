<script lang="ts">
	// The + in the middle of a phone's bar. A tap opens what can be added. Where talking is on (`can`), holding it turns it
	// into a microphone for as long as it is held, and what was said is carried out; without it, it is the button alone.
	import { flushSync } from 'svelte';
	import { newId } from '#lib/stats/model.ts';
	import { showToast } from '#lib/toast.svelte.ts';
	import { hold } from './hold.ts';
	import type { Talk } from './talk.svelte.ts';
	import TalkCard from './TalkCard.svelte';

	let {
		onadd,
		can = false,
		told
	}: {
		onadd: () => void;
		/** Words can be made of what is said. */
		can?: boolean;
		/** What was said, to be carried out. Gives why nothing came of it, if so. */
		told: (words: string) => Promise<string | void>;
	} = $props();

	let talk = $state.raw<Talk>();
	/** The card with the words, while there is one. */
	let card = $state<HTMLElement>();
	let box = $state<HTMLTextAreaElement>();
	function write() {
		flushSync();
		box?.focus({ preventScroll: true });
		box?.setSelectionRange(box.value.length, box.value.length);
	}
	$effect(() => {
		if (!can) return;
		let made: Talk | undefined;
		let gone = false;
		let wake = () => {};
		void Promise.all([import('./talk.svelte.ts'), import('./listen.svelte.ts')]).then(([t, l]) => {
			if (gone) return;
			talk = made = new t.Talk({
				listen: (failed) => l.listen({ send: l.send, id: newId(), failed }),
				told: (words) => told(words),
				write,
				say: (text) => showToast(text),
				hidden: () => document.visibilityState === 'hidden'
			});
			wake = l.wake;
			seen();
		}, () => undefined); // not fetched, without a connection: it stays the + it is
		// Whoever opens the app may talk soon.
		const seen = () => (document.visibilityState === 'hidden' ? made?.leave() : wake());
		document.addEventListener('visibilitychange', seen);
		return () => {
			gone = true;
			document.removeEventListener('visibilitychange', seen);
			made?.end();
			talk = undefined;
		};
	});
	const on = $derived(talk?.on ?? false);
	const reading = $derived(talk?.mode === 'reading');
	/** It is a microphone now. */
	const mic = $derived(on && !reading && talk?.mode !== 'writes');
</script>

<button
	type="button"
	class="tab-add"
	class:can-hold={talk}
	class:mic
	class:hears={talk?.mode === 'hears' || talk?.mode === 'edit'}
	class:away={talk?.mode === 'away'}
	data-add
	aria-label={reading ? 'Doing what you said' : mic ? 'Finish talking' : talk ? 'Add, or hold to talk' : 'Add'}
	aria-haspopup={mic || reading ? undefined : 'dialog'}
	aria-disabled={reading || undefined}
	onclick={() => (mic ? talk?.finish() : reading || onadd())}
	{@attach talk && hold(talk.grip, () => card)}
	><svg class="plus" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg
	>{#if talk}<svg class="ear" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5a2.75 2.75 0 0 0-2.75 2.75v5a2.75 2.75 0 0 0 5.5 0v-5A2.75 2.75 0 0 0 12 3.5zM6 11.25a6 6 0 0 0 12 0M12 17.25v3.25" /></svg>{/if}</button
>
{#if talk && on}<TalkCard mode={talk.mode} words={talk.words} hands={talk.hands} problem={talk.problem} loud={talk.loud} onedit={talk.edit} onwrite={talk.write} onsend={talk.send} oncancel={talk.drop} bind:card bind:box />{/if}

<style>
	/* The finger stays the button's: no scrolling, no selection and no menu of the phone's under it. */
	.can-hold {
		touch-action: none;
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
	}
	.can-hold > svg {
		grid-area: 1 / 1;
	}
	.ear {
		opacity: 0;
		transform: scale(0.4) rotate(-90deg);
	}
	.mic {
		z-index: 1;
	}
	.mic > .plus {
		opacity: 0;
		transform: scale(0.4) rotate(90deg);
	}
	.mic > .ear {
		opacity: 1;
		transform: scale(1.25);
	}
	.mic::before {
		transform: scale(1.25);
	}
	/* Lit only once it hears: wider than a thumb, so it shows around one. */
	.hears {
		color: var(--on-accent);
	}
	.mic.hears::before {
		transform: scale(1.42);
		background: var(--accent);
		box-shadow: 0 0 0 calc(1.5 * var(--pitch)) color-mix(in srgb, var(--accent) 28%, transparent);
	}
	.mic.away::before {
		background: var(--ink-muted);
	}
	@media (prefers-reduced-motion: no-preference) {
		.can-hold::before {
			transition:
				transform var(--duration-settle) var(--ease-settle),
				background-color var(--duration-quick) var(--ease-standard);
		}
		.can-hold > svg {
			transition:
				transform var(--duration-settle) var(--ease-settle),
				opacity var(--duration-quick) var(--ease-standard);
		}
	}
	@media (forced-colors: active) {
		.mic.hears::before {
			background: Highlight;
		}
	}
</style>
