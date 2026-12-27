<script lang="ts">
	// One question of a sheet with everything that answers it, in a frame of its own (sheet-part.css): its name on top, a
	// line on what it means where it needs one, then its controls. Two questions never share a frame and no control stands
	// without a name, so what belongs together shows before a word of it is read. One inside another (a phase's own days)
	// has its name and no second frame.
	//
	// On a wider screen the same controls open in the line itself, which is their frame. There the part draws only what is
	// in it, or with `wide` the label or the group that names it.
	import type { Snippet } from 'svelte';
	import { readPhone } from '#lib/wide.ts';

	let {
		name,
		note = '',
		named = true,
		control = false,
		blocks = false,
		wide = 'bare',
		children,
		after
	}: {
		name: string;
		/** What it means or what follows from it, small, under its name. */
		note?: string;
		/** Whether the name shows: not where it is the sheet's own title. It is there for a screen reader. */
		named?: boolean;
		/** It holds one control, which the name is the label of. */
		control?: boolean;
		/** It holds blocks with a layout of their own (a settings list, a form), a group's 16 apart, not a line for each field. */
		blocks?: boolean;
		/** What stands round it on a wider screen: nothing, the control's label, or a frame with the name in its edge. */
		wide?: 'bare' | 'label' | 'group';
		children: Snippet;
		/** Under the control, outside its label: what belongs to the answer given. */
		after?: Snippet;
	} = $props();
	const phone = readPhone();
	const uid = $props.id();
</script>

{#snippet head()}<span class="sp-name" class:vh={!named} id={uid}>{name}</span>{/snippet}

{#if phone.current}
	<section class="card sheet-part" class:sp-blocks={blocks} aria-labelledby={uid}>
		{#if control}
			<label class="sp-one">{@render head()}{#if note}<span class="sp-note meta">{note}</span>{/if}{@render children()}</label>
		{:else}
			<h3 class:vh={!named}>{@render head()}</h3>
			{#if note}<p class="sp-note meta">{note}</p>{/if}
			{@render children()}
		{/if}
		{@render after?.()}
	</section>
{:else if wide === 'label'}
	<label>{name} {@render children()}</label>
	{@render after?.()}
{:else if wide === 'group'}
	<fieldset class="card">
		<legend class="muted">{name}</legend>
		{@render children()}
		{@render after?.()}
	</fieldset>
{:else}
	{@render children()}
	{@render after?.()}
{/if}

<style>
	fieldset {
		border: 1px solid var(--line);
		border-radius: var(--radius-inset);
	}
	/* A form card on the ground (the guided parts) floats with a module's corners (EL.2); in a line's card it is flat, with
	   an inset's. */
	fieldset.card {
		border-radius: var(--radius-card);
	}
	:global(:is(.card, .shelf, dialog)) fieldset.card {
		border-radius: var(--radius-inset);
	}
</style>
