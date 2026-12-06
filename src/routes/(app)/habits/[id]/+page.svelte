<script lang="ts">
	// A habit's page. Starting over from what the server has (an Undo, a cancelled change) makes the
	// page anew rather than patching its state. The control pressed goes with the old page, so focus
	// goes to the one in its place on the new page, never to the page itself.
	import { onDestroy, tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { online } from '#lib/reachability.ts';
	import { page } from '$app/state';
	import type { ScheduleForm } from '#lib/forms.ts';
	import Editor from './Editor.svelte';

	let { data, form } = $props();
	let times = $state(0);
	let openLines = $state<string[]>([]);
	let seed = $state.raw<ScheduleForm | null>(null);
	let gone = false;
	onDestroy(() => (gone = true));
	async function reset(open: string[] = [], from: ScheduleForm | null = null, focus: string[] = []) {
		if (gone) return;
		// Offline there is nothing to load, and trying would show an error page.
		if (online()) await refreshAll();
		openLines = open;
		seed = from;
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

<!-- A new one starts anew for each way to start it: step by step, blank, a copy. -->
{#key `${data.id}:${data.isNew ? page.url.search : ''}:${times}`}<Editor {data} {form} {openLines} {seed} onreset={reset} />{/key}
