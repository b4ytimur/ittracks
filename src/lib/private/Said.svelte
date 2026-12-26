<script lang="ts">
	// A text that may hold a hidden private habit's name: drawn as it is, its pixels, and read out as "Private habit".
	import { hasPixels, spoken } from './scramble.ts';

	let { text }: { text: string } = $props();
</script>

{#if hasPixels(text)}<span aria-hidden="true">{text}</span><span class="vh">{spoken(text)}</span>{:else}{text}{/if}
