<script lang="ts">
	// One value of a record on a phone: a row with a label over the sentence it means, and a tap anywhere on it opens the
	// controls in a sheet. It takes what SaidLine takes, so a page picks either. A change that would rewrite past days waits
	// in the sheet for its own Save; closed before that, the row says "not saved". Every other change saves by itself, and
	// Done only closes. Without `row` it is the sheet alone, opened from elsewhere (Rename in a ⋯).
	import type { Snippet } from 'svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import HeldChange from './HeldChange.svelte';

	let {
		id,
		label,
		words,
		title,
		line = '',
		open = $bindable(false),
		row = true,
		act = '',
		held = false,
		was = '',
		effect: effectText = '',
		saving = false,
		problem = '',
		onsave,
		oncancel,
		onremove,
		removeLabel,
		children,
		question
	}: {
		id: string;
		label: string;
		words: string;
		/** The sheet's name where it isn't the label's. */
		title?: string;
		/** Under the sheet's title: what it comes to now, as its controls stand. */
		line?: string;
		open?: boolean;
		row?: boolean;
		/** A word at the row's end, where a tap on it isn't expected ("Change", in a list that is picked from). */
		act?: string;
		/** Changed, and waiting for its Save. */
		held?: boolean;
		/** What it said before. */
		was?: string;
		/** What saving it does. */
		effect?: string;
		saving?: boolean;
		problem?: string;
		onsave?: () => void;
		oncancel?: () => void;
		onremove?: () => void;
		removeLabel?: string;
		children: Snippet;
		/** The one question a held change asks. */
		question?: Snippet;
	} = $props();

	// Done closes the sheet itself, before its controls go: a box still being typed in then loses the focus and saves, also
	// on a phone, where a tap on a button leaves it in the box.
	let sheet = $state<Sheet>();
	// Opened and closed from outside too: a line just added opens, one that was saved or taken away closes.
	$effect(() => {
		if (open) sheet?.show();
		else sheet?.close();
	});
</script>

<div class="su-row" class:su-alone={!row} id="line-{id}">
	{#if row}
		<button type="button" class="su-open" aria-haspopup="dialog" onclick={() => (open = true)}>
			<span class="su-lab"><span class="su-label meta">{label}</span>{#if held}<span class="tag pending"><span aria-hidden="true">→ </span>not saved</span>{/if}</span>
			<span class="su-words">{words}</span>
			{#if act}<span class="su-act">{act}</span>{/if}
		</button>
		{#if problem && !open}<p class="error meta" role="alert">{problem}</p>{/if}
	{/if}
	<Sheet bind:this={sheet} bind:open title={title ?? label} {line}>
		{#if open}
			<div class="su-body">
				{@render children()}
				{#if problem}<p class="error meta" role="alert">{problem}</p>{/if}
				{#if held}<SheetPart name="Not saved yet"><HeldChange {label} {held} {was} effect={effectText} {saving} {onsave} {oncancel} {question} /></SheetPart>{/if}
				<!-- What takes something away stands last, on its own, and says what it takes. -->
				{#if onremove}<div class="card ways"><button type="button" onclick={onremove}>{removeLabel ?? `Remove “${label}”`}</button></div>{/if}
			</div>
			{#if !held}<button type="button" class="sheet-act" onclick={() => sheet?.close()}>Done</button>{/if}
		{/if}
	</Sheet>
</div>

<style>
	p {
		margin: 0;
	}
</style>
