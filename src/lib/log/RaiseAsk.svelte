<script lang="ts">
	// "Raise the targets?" as a notice, on Today and on the habit's page: what a raise would change, a line for each Task,
	// and the answer. With several Tasks, Choose… opens the whole list with a box each: raise the ticked ones, or all of
	// them with none ticked. Knows nothing of how it is answered (raise.ts answerRaise).
	import type { Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { fewLines, raiseText, type RaiseLine } from '#lib/engine/progression.ts';

	let {
		name,
		said,
		changes,
		choosing = false,
		answers = true,
		busy = false,
		no = 'Not yet',
		off = false,
		onraise,
		onno,
		more
	}: {
		/** The habit's, for the buttons' own names. */
		name: string;
		/** The question. */
		said: string;
		changes: RaiseLine[];
		/** The list is open from the start. */
		choosing?: boolean;
		/** Whether it can be answered here; without, it only says so. */
		answers?: boolean;
		busy?: boolean;
		/** What leaves the targets as they are is called. */
		no?: string;
		/** Struck: the view hides this line. */
		off?: boolean;
		/** The Slots to raise; null: every one. */
		onraise: (slots: string[] | null) => void;
		onno: () => void;
		more?: Snippet;
	} = $props();

	const uid = $props.id();
	const several = $derived(changes.length > 1);
	let opened = $state<boolean | null>(null);
	const open = $derived(answers && several && (opened ?? choosing));
	const ticked = new SvelteSet<string>();
	const keyOf = (c: RaiseLine) => c.slots.join();
	const picked = $derived(open ? changes.filter((c) => ticked.has(keyOf(c))) : []);
	const words = $derived(!several ? 'Raise' : !picked.length || picked.length === changes.length ? 'Raise all' : `Raise ${picked.length} of ${changes.length}`);
</script>

<div class="notice raise-ask" class:line-off={off}>
	<span class="notice-text meta" id="{uid}-q">{said}{open || !changes.length ? '' : ` ${fewLines(changes.map(raiseText)).join(' · ')}`}</span>
	{#if open}
		<ul class="raise-list" id="{uid}-list" aria-labelledby="{uid}-q">
			{#each changes as c (keyOf(c))}
				<li><label><input type="checkbox" bind:checked={() => ticked.has(keyOf(c)), (on) => void (on ? ticked.add(keyOf(c)) : ticked.delete(keyOf(c)))} /> <span>{c.name} <span class="meta">{c.what}</span></span></label></li>
			{/each}
		</ul>
	{/if}
	<span class="notice-acts">
		{#if answers}
			<button type="button" class="quiet" aria-label="{words}{several ? ' of' : ''} the targets of {name}" aria-disabled={busy} onclick={() => onraise(picked.length && picked.length < changes.length ? picked.flatMap((c) => c.slots) : null)}>{words}</button>
			{#if several && !choosing}<button type="button" class="quiet" aria-expanded={open} aria-controls={open ? `${uid}-list` : undefined} aria-label="Choose which targets of {name} to raise" onclick={() => (opened = !open)}>Choose…</button>{/if}
			<button type="button" class="quiet" aria-label="{no} for {name}" aria-disabled={busy} onclick={onno}>{no}</button>
		{/if}
		{@render more?.()}
	</span>
</div>

<style>
	/* Hidden by the view, in a row opened with ›: struck and muted. */
	.line-off > .notice-text {
		color: var(--ink-muted);
		text-decoration: line-through;
	}
	.raise-list {
		flex: 1 1 100%;
		display: grid;
		gap: var(--space-tight);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.raise-list label {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		margin: 0;
		color: var(--ink);
	}
	.raise-list input {
		margin: 0;
	}
	@media (max-width: 39.99rem) {
		.raise-list {
			gap: 0;
		}
		.raise-list label {
			min-block-size: var(--target-touch);
		}
		.raise-list .meta {
			display: block;
		}
	}
</style>
