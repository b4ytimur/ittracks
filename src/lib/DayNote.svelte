<script lang="ts">
	// The day note (J3): one free Markdown note per day, on Today and a past day. Not a habit, no streak. It saves
	// itself a moment after you stop typing; offline it waits on this device and syncs later (SavedNote). Another day
	// is a note of its own: what was typed for the day before is saved to that day, and the box starts from this one's.
	import { ex } from '#lib/turn.svelte.ts';
	import SavedNote from '#lib/log/SavedNote.svelte';

	let { date, text, link = true }: { date: string; text: string; link?: boolean } = $props();
</script>

<section class="card float daynote" aria-label="Day note">
	{#key date}
		<SavedNote {text} url="/journal?/dayNote" fields={[['date', date]]} label="Day note" what="Day note" rows={3} placeholder="{ex('dayNote')} Markdown works.">
			{#snippet foot()}{#if link}<a class="meta" href="/history?notes">Journal</a>{/if}{/snippet}
		</SavedNote>
	{/key}
</section>

<style>
	.daynote {
		margin-top: var(--space-group);
	}
</style>
