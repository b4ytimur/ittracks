<script lang="ts">
	// What a phone's + opens: a line to write a to-do in, there at once, and under it everything else that can be added.
	// Once a to-do is begun the rest steps aside, so what was read of it and what adds it stand over the keyboard.
	import TodoBox from '#lib/todos/TodoBox.svelte';
	import Sheet from './Sheet.svelte';
	import WayGroups from './WayGroups.svelte';
	import type { Way } from './Ways.svelte';

	let {
		todo = null,
		items
	}: {
		/** What the to-do's line needs to know; null where a to-do can't be added. */
		todo?: { today: string; reminds: boolean } | null;
		/** Everything else, a row each. */
		items: Way[];
	} = $props();

	let sheet = $state<Sheet>();
	let line = $state<TodoBox>();
	let open = $state(false);
	let begun = $state(false);
	$effect(() => {
		if (!open) line?.rest();
	});
	export const show = () => sheet?.show();
</script>

<Sheet title="Add" bind:this={sheet} bind:open>
	{#if todo}<TodoBox {...todo} at="sheet" bind:this={line} bind:begun onclose={() => sheet?.close()} />{/if}
	{#if !todo || !begun}<WayGroups items={todo ? [{ label: 'Something else', heading: true }, ...items] : items} onpick={() => sheet?.close()} />{/if}
</Sheet>
