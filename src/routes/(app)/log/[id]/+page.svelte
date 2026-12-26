<script lang="ts">
	import Log from './Log.svelte';
	import Routine from './Routine.svelte';

	let { data, form } = $props();
	// Turned when the log on the server changed under the page, by an Undo kept from before a reload.
	let turn = $state(0);
</script>

<!-- One log can lead to another (a routine's step, and back): each starts from its own. -->
{#if data.routine}
	{#key data.routine.occurrenceId}<Routine routine={data.routine} today={data.today} back={data.back} canLog={data.canLog} note={data.note} />{/key}
{:else}
	{#key `${data.occurrence.id} ${turn}`}<Log {data} {form} onagain={() => turn++} />{/key}
{/if}
