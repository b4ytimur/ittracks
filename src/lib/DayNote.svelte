<script lang="ts">
	// The day note (J3): one free Markdown note per day, on Today and a past day. Not a habit, no streak. It saves
	// itself a moment after you stop typing; offline it waits on this device and syncs later (SavedNote). Another day
	// is a note of its own: what was typed for the day before is saved to that day, and the box starts from this one's.
	// On a phone + opens the same note in a sheet. Only one of the two saves: the one on the page rests while that is open.
	import { ex } from '#lib/turn.svelte.ts';
	import SavedNote from '#lib/log/SavedNote.svelte';
	import NoteBox from '#lib/NoteBox.svelte';

	let {
		date,
		text,
		link = true,
		part = false,
		rests = false,
		onwrite
	}: {
		date: string;
		text: string;
		link?: boolean;
		/** It stands in a phone's sheet, as one part of it. */
		part?: boolean;
		/** It is being written somewhere else just now: it shows the words and saves nothing. */
		rests?: boolean;
		/** What it says, as it is typed. */
		onwrite?: (text: string) => void;
	} = $props();
</script>

{#snippet foot()}{#if link}<a class="meta" href="/history?notes">Journal</a>{/if}{/snippet}

<section class="card daynote" class:sheet-part={part} aria-label="Day note">
	{#key date}
		{#if rests}<NoteBox value={text} label="Day note" />
		{:else}<SavedNote {text} url="/journal?/dayNote" fields={[['date', date]]} label="Day note" what="Day note" rows={3} placeholder="{ex('dayNote')} Markdown works." {foot} {onwrite} />{/if}
	{/key}
</section>

<style>
	.daynote:not(.sheet-part) {
		margin-top: var(--space-group);
	}
</style>
