<script lang="ts" generics="T extends string | number">
	// The answers of a question of which several can hold, inside its SheetPart on a phone: a row each, with a ✓ on every one
	// that is on (SheetPick is its one of a few).
	let {
		label,
		options,
		on,
		onturn
	}: {
		/** What is asked, for a screen reader. */
		label: string;
		options: { value: T; label: string; /** What it comes to, under its name. */ note?: string }[];
		/** The values that are on. */
		on: readonly T[];
		onturn: (value: T, on: boolean) => void;
	} = $props();
</script>

<div class="ways" class:ways-told={options.some((o) => o.note)} role="group" aria-label={label}>
	{#each options as o (o.value)}
		<label><input class="vh" type="checkbox" value={o.value} checked={on.includes(o.value)} onchange={(e) => onturn(o.value, e.currentTarget.checked)} /><span class="menu-label">{o.label}</span>{#if o.note}<span class="menu-note meta">{o.note}</span>{/if}<span class="menu-check" aria-hidden="true">✓</span></label>
	{/each}
</div>
