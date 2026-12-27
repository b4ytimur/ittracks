<script lang="ts" generics="T extends string | number | boolean | null | undefined">
	// The answers of a question of which one holds, inside its SheetPart: on a phone a row each, its name over what it comes
	// to, with a ✓ on the one picked (sheet.css, .ways); on a wider screen a radio button and its sentence, as in any form.
	import { readPhone } from '#lib/wide.ts';

	let {
		label,
		options,
		value = $bindable(),
		onpick,
		name
	}: {
		/** What is asked, for a screen reader. */
		label: string;
		options: { value: T; label: string; /** What it comes to: "Wait: the Variant stays due". */ note?: string; blocked?: boolean }[];
		value: T;
		onpick?: (value: T) => void;
		/** The name its radio buttons share, where something else reads it. */
		name?: string;
	} = $props();
	const phone = readPhone();
	const uid = $props.id();
	function pick(v: T) {
		value = v;
		onpick?.(v);
	}
	const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
</script>

{#if phone.current}
	<div class="ways ways-told" role="radiogroup" aria-label={label}>
		{#each options as o, i (i)}
			<label class:blocked-way={o.blocked}>
				<input class="vh" type="radio" name={name ?? uid} checked={o.value === value} disabled={o.blocked} aria-describedby={o.note ? `${uid}-${i}` : undefined} onchange={() => pick(o.value)} />
				<span class="menu-label">{o.label}</span>
				{#if o.note}<span class="menu-note meta" id="{uid}-{i}">{capital(o.note)}</span>{/if}
				<span class="menu-check" aria-hidden="true">✓</span>
			</label>
		{/each}
	</div>
{:else}
	{#each options as o, i (i)}
		<label style="color: var(--ink)"><input type="radio" name={name ?? uid} checked={o.value === value} disabled={o.blocked} onchange={() => pick(o.value)} /> {o.label}{o.note ? `: ${o.note}` : ''}</label>
	{/each}
{/if}
