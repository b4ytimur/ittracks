<script lang="ts">
	// A Task's page; see the habit's for why it starts over instead of patching its state, and where focus goes then.
	import { onDestroy, tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { online } from '#lib/reachability.ts';
	import Editor from './Editor.svelte';

	let { data, form } = $props();
	let times = $state(0);
	let openLines = $state<string[]>([]);
	let gone = false;
	onDestroy(() => (gone = true));
	async function reset(open: string[] = [], focus: string[] = []) {
		if (gone) return;
		// Offline there is nothing to load, and trying would show an error page.
		if (online()) await refreshAll();
		openLines = open;
		times++;
		if (!focus.length) return;
		await tick();
		const at = document.activeElement;
		if (gone || (at && at !== document.body && at.isConnected)) return;
		for (const s of focus) {
			const el = document.querySelector<HTMLElement>(s);
			el?.focus();
			if (el && document.activeElement === el) return;
		}
	}
</script>

{#key `${data.taskId}:${times}`}<Editor {data} {form} {openLines} onreset={reset} />{/key}
