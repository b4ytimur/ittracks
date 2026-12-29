<script lang="ts">
	// The + in the middle of a phone's bar. A tap opens what can be added. With the test of the held + on (test.svelte.ts),
	// holding it turns it into a microphone for as long as it is held; without it, it is the button alone, and what opens
	// a microphone isn't even fetched.
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { showToast } from '#lib/toast.svelte.ts';
	import { hold } from './hold.ts';
	import type { Talk } from './talk.svelte.ts';
	import { holdTest, keepTry, readHoldTest } from './test.svelte.ts';
	import TalkCard from './TalkCard.svelte';

	let { onadd }: { onadd: () => void } = $props();

	let talk = $state.raw<Talk>();
	let moved = () => {};
	$effect(readHoldTest);
	$effect(() => {
		if (!holdTest.on) return;
		let made: Talk | undefined;
		let gone = false;
		void Promise.all([import('./talk.svelte.ts'), import('./ears.ts')]).then(async ([t, { watchMay }]) => {
			const may = await watchMay();
			if (gone) return;
			moved = t.movedOn;
			// One try with the echo taken out, the next without: which of the two opens faster is part of the question.
			talk = made = new t.Talk({ may, stays: () => holdTest.stays, way: () => ({ echo: holdTest.tries.length % 2 === 0 }), tried: keepTry, say: (text) => showToast(text), hidden: () => document.visibilityState === 'hidden' });
		}, () => undefined); // not fetched, without a connection: it stays the + it is
		const left = () => document.visibilityState === 'hidden' && made?.leave();
		document.addEventListener('visibilitychange', left);
		return () => {
			gone = true;
			document.removeEventListener('visibilitychange', left);
			made?.end();
			talk = undefined;
		};
	});
	const path = $derived(page.url.pathname);
	let was = '';
	$effect(() => {
		if (was && was !== path) untrack(() => moved());
		was = path;
	});
	// Turned back to closing after each try: the one still open closes too.
	$effect(() => {
		if (!holdTest.stays) untrack(() => talk && !talk.on && talk.leave());
	});
	const on = $derived(talk?.on ?? false);
</script>

<button
	type="button"
	class="tab-add"
	class:can-hold={talk}
	class:mic={on}
	class:hears={talk?.mode === 'hears'}
	class:away={talk?.mode === 'away'}
	data-add
	aria-label={on ? 'Finish talking' : talk ? 'Add, or hold to talk' : 'Add'}
	aria-haspopup={on ? undefined : 'dialog'}
	onclick={() => (on ? talk?.finish() : onadd())}
	{@attach talk && hold(talk.grip)}
	><svg class="plus" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg
	>{#if talk}<svg class="ear" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5a2.75 2.75 0 0 0-2.75 2.75v5a2.75 2.75 0 0 0 5.5 0v-5A2.75 2.75 0 0 0 12 3.5zM6 11.25a6 6 0 0 0 12 0M12 17.25v3.25" /></svg>{/if}</button
>
{#if talk && on}<TalkCard mode={talk.mode} hands={talk.hands} loud={talk.loud} oncancel={talk.drop} />{/if}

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
