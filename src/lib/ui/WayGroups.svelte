<script lang="ts">
	// The rows of a phone's sheet, in cards: the rows up to a '-' or the next heading belong together, so they share one, and
	// a heading is its name. Each card is a list of Ways. What stands round them (a role=menu, a sheet) is the caller's.
	import Ways, { type Way } from './Ways.svelte';

	let {
		items,
		onpick,
		menu = false,
		told = false
	}: {
		items: (Way | '-')[];
		/** A row was pressed: the sheet closes. */
		onpick?: () => void;
		/** The rows of a role=menu (Ways). */
		menu?: boolean;
		/** Each row says what it does under its name (.ways-told). */
		told?: boolean;
	} = $props();

	const groups = $derived.by(() => {
		const out: { name: string; rows: Way[] }[] = [{ name: '', rows: [] }];
		for (const w of items) {
			if (w === '-' || w.heading) out.push({ name: w === '-' ? '' : w.label, rows: [] });
			else out.at(-1)!.rows.push(w);
		}
		return out.filter((g) => g.rows.length);
	});
</script>

{#each groups as g, i (i)}
	<div class="card ways" class:ways-told={told} role={g.name || menu ? 'group' : undefined} aria-label={g.name || undefined}>
		{#if g.name}<p class="sp-name" aria-hidden="true">{g.name}</p>{/if}
		<Ways items={g.rows} {onpick} {menu} />
	</div>
{/each}
