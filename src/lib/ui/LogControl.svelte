<script lang="ts" module>
	export type { Way } from './MenuButton.svelte';
</script>

<script lang="ts">
	// Log a habit: the usual way on the button, the others behind ⋯. Once logged, the same control says what it came to
	// ("✓ Target", on a good fill; "↷ Skipped", plain), its ⋯ holds View and Undo, and the hold's Undo stands in for ⋯.
	import type { Snippet } from 'svelte';
	import { enhance } from '#lib/enhance.ts';
	import MenuButton, { type Way } from './MenuButton.svelte';

	let {
		name,
		act,
		ways = [],
		number,
		primary = false,
		done,
		undo
	}: {
		name: string;
		act?: Way;
		/** A number to fill in (− and + beside it) in the act's place. */
		number?: Snippet;
		ways?: (Way | '-')[];
		primary?: boolean;
		/** Logged: the word for what it came to ("Done", "Target", "Skipped") in the act's place, and that said in full ("Done at Target").
		    A day only looked at says Missed the same way, with its own mark. */
		done?: { word: string; said: string; skipped: boolean; mark?: string };
		/** Just logged, for the hold: one tap undoes it, in the ⋯'s place. */
		undo?: () => void;
	} = $props();
	const uid = $props.id();
</script>

{#if done}
	<div class="log-control">
		<span class="button log-act log-done" class:skipped={done.skipped}><span class="mark" aria-hidden="true">{done.mark ?? (done.skipped ? '↷' : '✓')}</span> {done.word}</span>
		{#if undo}
			<button type="button" class="log-more log-done log-undo" class:skipped={done.skipped} aria-label="Undo {name}" onclick={undo}>Undo</button>
		{:else if ways.length}
			<MenuButton class="log-more log-done {done.skipped ? 'skipped' : ''}" label="{done.said}: {name}. More" menuLabel={name} items={ways} />
		{/if}
	</div>
{:else if number}
	<div class="log-control log-counts">
		<div class="log-number">{@render number()}</div>
		{#if ways.length}<MenuButton class="log-more" label="More ways to log {name}" menuLabel="Log {name}" items={ways} />{/if}
	</div>
{:else if act}
	{#if act.action}
		<!-- Drawn anew for another log (the row stays from day to day), so what it does after is about that one. -->
		{#key act.fields?.occurrence}
			<form id={uid} method="POST" action={act.action} use:enhance={act.submit ?? (() => {})} hidden>
				{#each Object.entries(act.fields ?? {}) as [k, v] (k)}<input type="hidden" name={k} value={v} />{/each}
			</form>
		{/key}
	{/if}
	<div class="log-control">
		{#if act.href}
			<a class="button log-act" class:primary href={act.href} aria-label="{act.label}: {name}">{act.label}</a>
		{:else if act.action}
			<button class="log-act" class:primary form={uid} aria-label="{act.label}: {name}">{act.label}</button>
		{:else}
			<button type="button" class="log-act" class:primary onclick={act.onselect} aria-label="{act.label}: {name}">{act.label}</button>
		{/if}
		{#if ways.length}<MenuButton class="log-more {primary ? 'primary' : ''}" label="More ways to log {name}" menuLabel="Log {name}" items={ways} />{/if}
	</div>
{/if}
