<script lang="ts" generics="T extends string">
	// One question in a phone's sheet and its few answers side by side, the one now pressed: Chip's track in the question's
	// part (SheetPart), each answer as wide as the next and tall enough for a thumb.
	import type { Snippet } from 'svelte';
	import SheetPart from './SheetPart.svelte';

	let {
		label,
		value,
		options,
		onpick,
		children
	}: {
		label: string;
		value: T;
		options: { value: T; label: string }[];
		onpick: (value: T) => void;
		/** What the answer comes to, under them. */
		children?: Snippet;
	} = $props();
</script>

<SheetPart name={label}>
	<div class="chips even" role="group" aria-label={label}>
		{#each options as o (o.value)}<button type="button" class="toggle" aria-pressed={o.value === value} onclick={() => o.value !== value && onpick(o.value)}><span data-reserve={o.label}>{o.label}</span></button>{/each}
	</div>
	{@render children?.()}
</SheetPart>
