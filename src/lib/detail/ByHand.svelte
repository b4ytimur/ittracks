<script lang="ts" generics="T extends string">
	// Something new, set up by hand on a phone: what it is called, one question with its answers in rows, and one large
	// button. Its own page opens next, with everything else, so nothing more is asked here. What it makes is the caller's.
	import type { Snippet } from 'svelte';
	import { keepEnter } from '#lib/keep-enter.ts';
	import OneOf from '#lib/ui/OneOf.svelte';

	let {
		name = $bindable(),
		placeholder,
		ask = '',
		options = [],
		value,
		onpick = () => {},
		under,
		act,
		doing,
		make
	}: {
		name: string;
		placeholder: string;
		/** The one question. Without options it isn't asked. */
		ask?: string;
		options?: { value: T; label: string; note?: string }[];
		value: T;
		onpick?: (value: T) => void;
		/** Under the answer picked. */
		under?: Snippet<[T]>;
		/** The button, and what it says meanwhile. */
		act: string;
		doing: string;
		/** Make it and go to its page. Returns why it wasn't made, or ''. */
		make: () => Promise<string>;
	} = $props();

	const uid = $props.id();
	let busy = $state(false);
	let problem = $state('');
	let box = $state<HTMLInputElement>();

	async function press(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		if (!name.trim()) return void ((problem = 'Give it a name first.'), box?.focus());
		busy = true;
		problem = await make();
		busy = false;
	}
	/** Enter puts the keyboard away: the question comes next. */
	const next = (e: KeyboardEvent) => e.key === 'Enter' && box?.blur();
</script>

<!-- Anything changed, also in a sheet of what is under an answer, takes the problem away; Enter in one of its boxes makes nothing. -->
<form class="by-hand" onsubmit={press} oninput={() => (problem = '')} novalidate {@attach keepEnter}>
	<div class="field">
		<label class="by-ask" for="{uid}-n">What is it called?</label>
		<input id="{uid}-n" bind:this={box} bind:value={name} {placeholder} maxlength="120" autocomplete="off" enterkeyhint="done" aria-invalid={problem && !name.trim() ? 'true' : undefined} aria-describedby={problem ? `${uid}-p` : undefined} onkeydown={next} />
	</div>
	{#if options.length}
		<div class="field">
			<span class="by-ask" id="{uid}-q">{ask}</span>
			<OneOf labelledby="{uid}-q" {options} {value} {onpick} {under} />
		</div>
	{/if}
	{#if problem}<p class="error meta" id="{uid}-p" role="alert">{problem}</p>{/if}
	<button class="primary" aria-disabled={busy}>{busy ? doing : act}</button>
	<p class="meta muted">Its page opens next, to set everything else.</p>
</form>

<style>
	p {
		margin: 0;
	}
	.by-hand {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-group);
	}
	.by-ask {
		margin: 0;
		color: var(--ink);
		font-size: var(--font-size-body);
		line-height: inherit;
		font-weight: 600;
	}
	.by-hand > .field > input {
		min-block-size: calc(12 * var(--pitch));
	}
	.by-hand > .primary {
		inline-size: 100%;
		min-block-size: var(--target-act);
		font-weight: 600;
	}
	.by-hand > .primary + p {
		margin-block-start: calc(-1 * var(--space-inline));
	}
</style>
