<script lang="ts">
	// What a phone's + opens: "Say anything" where it is on, a line to write a to-do in, there at once, and under them
	// everything else that can be added. Once one of the first two is begun the rest steps aside, so what was read of it
	// and what sends it stand over the keyboard.
	import { flushSync } from 'svelte';
	import Tell from '#lib/tell/Tell.svelte';
	import type { Talk } from '#lib/tell/talk.svelte.ts';
	import TodoBox from '#lib/todos/TodoBox.svelte';
	import Sheet from './Sheet.svelte';
	import WayGroups from './WayGroups.svelte';
	import type { Way } from './Ways.svelte';

	let {
		tell = null,
		todo = null,
		items
	}: {
		/** "Say anything" and its conversation, where it is on. */
		tell?: Talk | null;
		/** What the to-do's line needs to know; null where a to-do can't be added. */
		todo?: { today: string; reminds: boolean } | null;
		/** Everything else, a row each. */
		items: Way[];
	} = $props();

	let sheet = $state<Sheet>();
	let teller = $state<Tell>();
	let line = $state<TodoBox>();
	let open = $state(false);
	let begun = $state(false);
	let telling = $state(false);
	let told = $state(false);
	$effect(() => {
		if (!open) line?.rest();
	});
	export const show = () => sheet?.show();
	/** Opens it with the cursor in "Say anything", while the press that asked for it is still being answered: a phone brings its keyboard only then. */
	export function write() {
		sheet?.show();
		flushSync();
		teller?.write();
	}
</script>

<Sheet title={told ? 'Say anything' : 'Add'} bind:this={sheet} bind:open>
	{#if tell}<Tell talk={tell} {open} aside={begun && !telling} bind:begun={telling} bind:answered={told} bind:this={teller} />{/if}
	<!-- Hidden, not gone: a to-do begun before something was said keeps its words. -->
	{#if todo}<div class="line" hidden={telling}><TodoBox {...todo} at="sheet" bind:this={line} bind:begun onclose={() => sheet?.close()} /></div>{/if}
	{#if !telling && !begun}<WayGroups items={todo || tell ? [{ label: 'Something else', heading: true }, ...items] : items} onpick={() => sheet?.close()} />{/if}
</Sheet>

<style>
	.line:not([hidden]) {
		display: contents;
	}
</style>
