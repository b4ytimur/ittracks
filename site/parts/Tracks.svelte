<script lang="ts">
	// What a habit can hold: one card for each kind of field, as the app's own logging shows it.
	import { TRACKED } from '../facts.ts';
	import Section from './Section.svelte';
	import Word from './Word.svelte';

	const MOODS = ['Great', 'Good', 'OK', 'Low', 'Bad'];
	const SETS = 3;
	const GLASSES = 8;

	let at = $state(0);
	let set = $state(2);
	let weight = $state('82.5');
	let reps = $state('5');
	let seconds = $state(12 * 60 + 40);
	let running = $state(true);
	let mood = $state('Good');
	let glasses = $state(6);
	let lines = $state('The call with the landlord. Ten minutes, and it was done.');
	/** What is finished, by its place in TRACKED. */
	let done = $state<Record<number, boolean>>({});

	const clock = $derived(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
	const next = () => (at = (at + 1) % TRACKED.length);
	$effect(() => {
		if (TRACKED[at].say !== 'minutes' || !running || done[at]) return;
		const t = setInterval(() => (seconds += 1), 1000);
		return () => clearInterval(t);
	});
</script>

{#snippet finish(label: string, said = 'Logged')}
	<button type="button" class={['btn', done[at] ? 'done' : 'main']} onclick={() => (done[at] = !done[at])}>{done[at] ? `✓ ${said}` : label}</button>
{/snippet}

<Section lead="A habit has the fields you give it: a number, a count, a time, a tick, a choice or a text, in your own units.">
	{#snippet sentence()}It tracks <Word word={TRACKED[at].say} press={next} after="." />{/snippet}
	<div class="pane pad log">
		{#if TRACKED[at].say === 'weight and reps'}
			<div>
				<h3 class="title">Squat</h3>
				<p class="meta">{set > SETS ? `${SETS} sets` : `Set ${set} of ${SETS}`} · last time 80 kg, 5</p>
			</div>
			<div class="two">
				<label class="label">Weight (kg)<input class="field" inputmode="decimal" autocomplete="off" bind:value={weight} /></label>
				<label class="label">Reps<input class="field" inputmode="numeric" autocomplete="off" bind:value={reps} /></label>
			</div>
			<button type="button" class={['btn', set > SETS ? 'done' : 'main']} onclick={() => (set = set > SETS ? 2 : set + 1)}>{set > SETS ? '✓ Done' : `Done set ${set}`}</button>
		{:else if TRACKED[at].say === 'minutes'}
			<div>
				<h3 class="title">Spanish</h3>
				<p class="meta">20 minutes · after coffee</p>
			</div>
			<p class="figure" role="timer">{clock}</p>
			<div class="acts end">
				{#if !done[at]}<button type="button" class="btn" onclick={() => (running = !running)}>{running ? 'Pause' : 'Go on'}</button>{/if}
				{@render finish('Finish', `${Math.floor(seconds / 60)} min logged`)}
			</div>
		{:else if TRACKED[at].say === 'your mood'}
			<div>
				<h3 class="title">How was today?</h3>
				<p class="meta">A choice, with a number behind it for Stats</p>
			</div>
			<div class="acts close" role="group" aria-label="How was today?">
				{#each MOODS as m (m)}<button type="button" class="chip" aria-pressed={m === mood} onclick={() => (mood = m)}>{m}</button>{/each}
			</div>
			{@render finish('Finish')}
		{:else if TRACKED[at].say === 'glasses of water'}
			<div>
				<h3 class="title">Water</h3>
				<p class="meta">{glasses < GLASSES ? `${GLASSES - glasses} to go of ${GLASSES} glasses` : `${GLASSES} glasses, done`}</p>
			</div>
			<p class="figure">{glasses}</p>
			<div class="acts end">
				<button type="button" class="btn main" onclick={() => (glasses += 1)}>+1 glass</button>
				<button type="button" class="btn" aria-label="One glass less" onclick={() => (glasses = Math.max(0, glasses - 1))}>−1</button>
			</div>
		{:else if TRACKED[at].say === 'only that you did it'}
			<div>
				<h3 class="title">Make the bed</h3>
				<p class="meta">Nothing to fill in</p>
			</div>
			{@render finish('Done', 'Done')}
		{:else}
			<div>
				<h3 class="title">Journal</h3>
				<p class="meta">A different question each day</p>
			</div>
			<label class="label grow">What went better than you expected?<textarea class="field" rows="3" bind:value={lines}></textarea></label>
			{@render finish('Finish')}
		{/if}
	</div>
</Section>

<style>
	/* One height for all six, so changing the word moves nothing below. The act sits at the bottom of each. */
	.log { min-height: 17.75rem; gap: 1rem; }
	.log > :global(.btn), .end { margin-top: auto; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
	label { display: flex; flex-direction: column; gap: 0.375rem; }
	.grow { flex: 1; }
	input { height: 3.25rem; text-align: center; color: var(--ink); font-size: 1.5rem; font-weight: 600; font-variant-numeric: tabular-nums; }
	textarea { flex: 1; resize: none; padding: 0.625rem 0.75rem; color: var(--ink); font-size: 1rem; line-height: 1.5rem; }
	.chip { min-height: var(--target-touch); padding: 0.5rem 0.875rem; border: 1px solid var(--line-control); border-radius: var(--radius-control); background: var(--surface-raised); font-size: 0.95rem; line-height: 1.375rem; cursor: pointer; }
	.chip[aria-pressed='true'] { background: var(--ink); border-color: var(--ink); color: var(--surface-page); }
</style>
