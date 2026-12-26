<script lang="ts">
	// Whole features off, as under the app's Settings → Features. The word switches one more off each time, then all back on.
	import { FEATURES } from '../facts.ts';
	import Section from './Section.svelte';
	import Word from './Word.svelte';

	let off = $state<Record<string, boolean>>({ rewards: true });
	const gone = $derived(FEATURES.filter((f) => off[f.key]).map((f) => f.name.toLowerCase()));
	const said = $derived(gone.length === FEATURES.length ? 'all of it' : gone.length < 2 ? (gone[0] ?? 'nothing') : `${gone.slice(0, -1).join(', ')} and ${gone[gone.length - 1]}`);
	function more() {
		const next = FEATURES.find((f) => !off[f.key]);
		off = next ? { ...off, [next.key]: true } : {};
	}
</script>

<Section lead="Whole features switch off, on every page at once. What you logged with them is kept, for the day you want them back.">
	{#snippet sentence()}It leaves out <Word word={said} press={more} after="." />{/snippet}
	<div class="pane">
		{#each FEATURES as f (f.key)}
			<button type="button" role="switch" aria-checked={!off[f.key]} aria-label={f.name} aria-describedby="about-{f.key}" onclick={() => (off[f.key] = !off[f.key])}>
				<span class="what"><b>{f.name}</b><span class="meta" id="about-{f.key}">{f.about}</span></span>
				<span class="state" aria-hidden="true">{off[f.key] ? 'Off' : 'On'}</span>
			</button>
		{/each}
	</div>
</Section>

<style>
	button { display: flex; align-items: center; gap: 1rem; width: 100%; padding: 0.8125rem 1rem; border: 0; border-top: 1px solid var(--line); background: none; text-align: start; cursor: pointer; }
	button:first-child { border-top: 0; }
	button:focus-visible { outline-offset: -2px; border-radius: var(--radius-card); }
	.what { flex: 1; display: flex; flex-direction: column; }
	b { font-size: 0.95rem; font-weight: 600; }
	.state { font-size: 0.9rem; font-weight: 600; color: var(--accent-ink); }
	[aria-checked='false'] .state { color: var(--ink-muted); }
</style>
