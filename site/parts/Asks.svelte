<script lang="ts">
	// Setting things up by talking (docs/integrations.md, Set things up by talking): the assistant shows what it will make,
	// and makes it only after a yes. The conversations are examples.
	import Section from './Section.svelte';
	import Word from './Word.svelte';

	const A = 'A: Squat, Bench press, Row';
	const B = 'B: Deadlift, Overhead press, Pull-up';
	const ASKS = [
		{
			word: 'set up my gym days',
			ask: 'Gym every other day, A and B in turns.',
			plan: { name: 'Gym', lines: ['Every other day, A and B in turns', A, B] },
			change: { ask: 'Better on fixed days.', lines: ['Monday A, Wednesday B, Friday A', A, B] }
		},
		{
			word: 'find what helps my sleep',
			ask: 'What goes with a good night?',
			found: { said: 'On days without coffee after 14:00 you slept 35 minutes longer.', pairs: [{ name: 'No late coffee, 41 days', minutes: 440, said: '7 h 20' }, { name: 'Late coffee, 22 days', minutes: 405, said: '6 h 45' }], sure: 'Unlikely to be chance. It doesn’t show that the coffee is the cause.' }
		},
		{
			word: 'tidy up my evening',
			ask: 'Put stretching, the journal and tomorrow’s bag in one routine.',
			plan: { name: 'Evening', lines: ['From 21:30, in this order', 'Stretch, Journal, Pack the bag'] },
			change: { ask: 'The bag first.', lines: ['From 21:30, in this order', 'Pack the bag, Stretch, Journal'] }
		}
	];

	let at = $state(0);
	let changed = $state(false);
	let made = $state(false);
	const a = $derived(ASKS[at]);
	function next() {
		at = (at + 1) % ASKS.length;
		changed = made = false;
	}
</script>

{#snippet plan(name: string, lines: string[])}
	<div class="plan">
		<b>{name}</b>
		{#each lines as l (l)}<p>{l}</p>{/each}
	</div>
{/snippet}

<Section lead="Connect your assistant with a key. You choose what it may read and change, it shows what it will make before it saves, and it can undo it for a day.">
	{#snippet sentence()}Or ask Claude to <Word word={a.word} press={next} after="." />{/snippet}
	<div class="pane pad talk">
		<p class="ask">{a.ask}</p>
		<p class="by">Claude</p>
		{#if a.found}
			<p>{a.found.said}</p>
			<div class="pairs">
				{#each a.found.pairs as p (p.name)}
					<div>
						<span>{p.name}</span><b>{p.said}</b>
						<i style:width="{(p.minutes / a.found.pairs[0].minutes) * 100}%"></i>
					</div>
				{/each}
			</div>
			<p class="meta">{a.found.sure}</p>
		{:else if a.plan}
			<p>I’ll make this. Nothing is saved until you say yes.</p>
			{@render plan(a.plan.name, a.plan.lines)}
			{#if changed}
				<p class="ask">{a.change.ask}</p>
				<p class="by">Claude</p>
				<p>Then this. Still nothing saved.</p>
				{@render plan(a.plan.name, a.change.lines)}
			{/if}
			<div class="acts">
				<button type="button" class={['btn small', made ? 'done' : 'main']} onclick={() => (made = !made)}>{made ? '✓ Made · undo' : 'Yes, make it'}</button>
				{#if !changed && !made}<button type="button" class="btn small" onclick={() => (changed = true)}>Change something</button>{/if}
			</div>
		{/if}
	</div>
</Section>

<style>
	.talk { min-height: 21rem; }
	.ask { align-self: flex-end; max-width: 88%; padding: 0.75rem 1rem; border-radius: 16px 16px 4px 16px; background: var(--accent); color: var(--on-accent); }
	.by { font-size: var(--font-size-meta); line-height: 1.25rem; font-weight: 600; color: var(--ink-muted); }
	.plan { padding: 0.75rem 0.875rem; border: 1px solid var(--line); border-radius: var(--radius-control); background: var(--surface-sunken); }
	.plan p { font-size: 0.9rem; line-height: 1.375rem; color: var(--ink-muted); }
	.pairs { display: flex; flex-direction: column; gap: 0.75rem; }
	.pairs > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.25rem 0.75rem; font-size: 0.9rem; line-height: 1.25rem; }
	.pairs i { grid-column: 1 / -1; height: 10px; border-radius: 0 4px 4px 0; background: var(--accent); }
</style>
