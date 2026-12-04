<script lang="ts">
	// Deleting everything the desktop app keeps on this computer. The app asks first in a dialog of
	// its own, then closes once it is done.
	import { runAction } from '#lib/toast.svelte.ts';

	let { problem = $bindable('') }: { problem?: string } = $props();
	let closing = $state(false);

	async function erase() {
		problem = '';
		const r = await runAction<{ result: 'applied' | 'cancelled' }>('/settings?/deleteAllData', {});
		if (!r.ok) return void (problem = r.error ?? 'Nothing was deleted. Is ittracks still running?');
		closing = r.data?.result === 'applied';
	}
</script>

{#if closing}
	<p class="meta" role="status">Deleting your data. ittracks closes once it's done.</p>
{:else}
	<p class="meta">To keep a copy, use <a href="#download">Download your data</a> first.</p>
	<div><button type="button" class="danger" onclick={erase}>Delete everything…</button></div>
{/if}
