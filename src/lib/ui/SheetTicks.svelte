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
		options: { value: T; label: string }[];
		/** The values that are on. */
		on: readonly T[];
		onturn: (value: T, on: boolean) => void;
	} = $props();
</script>

<div class="ways" role="group" aria-label={label}>
	{#each options as o (o.value)}
		<label><input class="vh" type="checkbox" value={o.value} checked={on.includes(o.value)} onchange={(e) => onturn(o.value, e.currentTarget.checked)} /><span class="menu-label">{o.label}</span><span class="menu-check" aria-hidden="true">✓</span></label>
	{/each}
</div>
