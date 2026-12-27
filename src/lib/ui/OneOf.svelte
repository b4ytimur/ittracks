<script lang="ts" generics="T extends string">
	// One of a few, each a row that says what it comes to: the list of a sheet (sheet.css, .ways) in a card on the page, with
	// a ✓ on the one picked. Radio buttons under it, so the arrow keys move the choice. What belongs to the one picked (what
	// it holds, to change) stands right under its row.
	import type { Snippet } from 'svelte';

	let {
		labelledby,
		options,
		value,
		onpick,
		under
	}: {
		/** The id of the question on the page. */
		labelledby: string;
		options: { value: T; label: string; note?: string }[];
		value: T;
		onpick: (value: T) => void;
		/** Under the row picked. */
		under?: Snippet<[T]>;
	} = $props();
	const uid = $props.id();
</script>

<div class="card ways ways-told" role="radiogroup" aria-labelledby={labelledby}>
	{#each options as o (o.value)}
		<label>
			<input class="vh" type="radio" name={uid} checked={o.value === value} aria-describedby={o.note ? `${uid}-${o.value}` : undefined} onchange={() => onpick(o.value)} />
			<span class="menu-label">{o.label}</span>
			{#if o.note}<span class="menu-note meta" id="{uid}-{o.value}">{o.note}</span>{/if}
			<span class="menu-check" aria-hidden="true">✓</span>
		</label>
		{#if o.value === value && under}{@render under(o.value)}{/if}
	{/each}
</div>
