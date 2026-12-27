<script lang="ts">
	// The foot of one open value of a record, wherever it is opened (in its line, SaidLine, or in its sheet on a phone,
	// SaidSheet): a change that waits for its Save says what it was, what saving does and its one question, over Save and
	// Cancel; any other has only Remove, where the line can go.
	import type { Snippet } from 'svelte';

	let {
		label,
		held = false,
		was = '',
		effect = '',
		saving = false,
		onsave,
		oncancel,
		onremove,
		removeLabel,
		question
	}: {
		/** The line's own name: "Save days", "Remove cost". */
		label: string;
		/** Changed, and waiting for its Save. */
		held?: boolean;
		/** What it said before. */
		was?: string;
		/** What saving it does. */
		effect?: string;
		saving?: boolean;
		onsave?: () => void;
		oncancel?: () => void;
		onremove?: () => void;
		/** The remove button's words, naming what it removes; with none it says Remove and is named for its line. */
		removeLabel?: string;
		/** The one question a held change asks. */
		question?: Snippet;
	} = $props();
</script>

{#snippet removing()}
	{#if onremove}<button type="button" class="quiet su-end" aria-label={removeLabel ? undefined : `Remove ${label.toLowerCase()}`} onclick={onremove}>{removeLabel ?? 'Remove'}</button>{/if}
{/snippet}

{#if held}
	<div class="su-held">
		{#if was}<p class="meta su-was">Was {was}</p>{/if}
		{#if effect}<p class="meta">{effect}</p>{/if}
		{@render question?.()}
		<div class="l-cluster">
			<button type="button" aria-disabled={saving} onclick={() => !saving && onsave?.()}>{saving ? 'Saving…' : `Save ${label.toLowerCase()}`}</button>
			<button type="button" onclick={oncancel}>Cancel</button>
			{@render removing()}
		</div>
	</div>
{:else if onremove}
	<div class="l-cluster">{@render removing()}</div>
{/if}

<style>
	p {
		margin: 0;
	}
</style>
