<script lang="ts" generics="T extends string">
	// One question in a sheet and its few answers side by side, the one now pressed: Chip's track under its name, each
	// answer as wide as the next and tall enough for a thumb.
	let {
		label,
		value,
		options,
		onpick
	}: {
		label: string;
		value: T;
		options: { value: T; label: string }[];
		onpick: (value: T) => void;
	} = $props();
	const uid = $props.id();
</script>

<div class="sheet-choice">
	<span class="meta" id={uid}>{label}</span>
	<div class="chips even" role="group" aria-labelledby={uid}>
		{#each options as o (o.value)}<button type="button" class="toggle" aria-pressed={o.value === value} onclick={() => o.value !== value && onpick(o.value)}><span data-reserve={o.label}>{o.label}</span></button>{/each}
	</div>
</div>
