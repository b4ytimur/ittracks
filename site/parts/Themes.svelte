<script lang="ts">
	// The app's themes as tiles, each showing itself light and dark. Pressing one dresses the whole page in it.
	import { coloursOf, MODES } from '../../src/lib/themes/model.ts';
	import { PRESETS } from '../../src/lib/themes/presets.ts';
	let { id = $bindable() }: { id: string } = $props();
	const tiles = PRESETS.map((p) => ({ id: p.id, name: p.name, halves: MODES.map((m) => coloursOf(p, m)) }));
</script>

<div class="tiles" role="group" aria-label="Themes">
	{#each tiles as t (t.id)}
		<button type="button" title={t.name} aria-label={t.name} aria-pressed={t.id === id} onclick={() => (id = t.id)}>
			{#each t.halves as c, i (i)}
				<span style:background={c.page} aria-hidden="true"><i style:background={c.card} style:border-color={c.line}></i><i class="act" style:background={c.accent}></i></span>
			{/each}
		</button>
	{/each}
</div>

<style>
	.tiles { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0.5rem; }
	button { display: grid; grid-template-columns: 1fr 1fr; height: 2.75rem; padding: 0; border: 1px solid var(--line-control); border-radius: 8px; overflow: hidden; cursor: pointer; background: none; }
	button[aria-pressed='true'] { outline: 2px solid var(--ink); outline-offset: 2px; }
	button:focus-visible { outline: var(--focus-width) solid var(--focus-ring); outline-offset: 2px; }
	span { display: flex; flex-direction: column; justify-content: center; gap: 5px; padding: 0 6px; }
	i { height: 8px; border-radius: 2px; border: 1px solid; }
	.act { width: 60%; border: 0; }
	/* The tiles are pictures of the themes, so forced colours leave them theirs. */
	@media (forced-colors: active) { span, i { forced-color-adjust: none; } }
	@media (max-width: 56.25rem) {
		.tiles { gap: 0.375rem; }
		span { gap: 4px; padding: 0 3px; }
		i { height: 6px; border-radius: 1px; }
	}
</style>
