<script lang="ts">
	// The day's focus on the timer: all it counted today, over every habit and focus time, and the goal for the day, if
	// there is one. The goal is set here, in place: "4 h", "2:30", or a plain number of hours. Knows nothing of the clock.
	import { tick } from 'svelte';
	import { timeIn } from '#lib/time-text.ts';
	import { goalSaid, spanSaid } from './clock';

	let {
		minutes,
		goal = null,
		editing = $bindable(false),
		onsave
	}: {
		/** Null until it is known. */
		minutes: number | null;
		goal?: number | null;
		editing?: boolean;
		/** Keeps it (null: no goal), and answers why it couldn't, or ''. */
		onsave: (goal: number | null) => Promise<string>;
	} = $props();

	const uid = $props.id();
	const reached = $derived(goal !== null && minutes !== null && minutes >= goal);
	let text = $state('');
	let problem = $state('');
	let box = $state<HTMLInputElement>();
	let opener = $state<HTMLButtonElement>();

	async function open() {
		text = goal === null ? '' : goalSaid(goal);
		problem = '';
		editing = true;
		await tick();
		box?.select();
		box?.focus();
	}
	async function close() {
		editing = false;
		await tick();
		opener?.focus();
	}
	async function save(next: number | null) {
		problem = next === goal ? '' : await onsave(next);
		if (!problem) await close();
	}
	function submit(e: SubmitEvent) {
		e.preventDefault();
		const hours = timeIn(text, 60);
		const n = hours === null ? 0 : Math.round(hours * 60);
		if (n < 1 || n > 1440) problem = 'Write a time up to 24 hours, such as 4 h or 2:30.';
		else void save(n);
	}
</script>

{#if editing}
	<form class="focus-goal" onsubmit={submit}>
		<label for="{uid}-goal">Goal for the day</label>
		<p class="meta" id="{uid}-note">Every habit’s rounds and focus time count, together.</p>
		<input id="{uid}-goal" class="num" type="text" autocomplete="off" placeholder="4 h" bind:value={text} bind:this={box} oninput={() => (problem = '')} aria-describedby="{uid}-note {uid}-bad" aria-invalid={problem ? 'true' : undefined} />
		<p class="error" id="{uid}-bad" role="alert">{problem}</p>
		<div class="focus-goal-acts">
			{#if goal !== null}<button type="button" class="quiet" onclick={() => save(null)}>No goal</button>{/if}
			<button type="button" class="quiet" onclick={close}>Cancel</button>
			<button type="submit" class="primary">Save goal</button>
		</div>
	</form>
{:else}
	<p class="focus-day">
		{#if minutes !== null}<span><b class="num">{spanSaid(minutes)}</b> focused today</span>
			<button type="button" class="quiet" bind:this={opener} onclick={open}>{goal === null ? 'Set a goal' : `Goal ${goalSaid(goal)}`}{#if reached}<span aria-hidden="true"> ✓</span><span class="vh">, reached</span>{/if}</button>{/if}
	</p>
{/if}

<style>
	/* As high with the total as before it is known, so nothing under it moves. */
	.focus-day {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0 var(--space-inline);
		min-block-size: var(--control-md);
		margin: 0;
		color: var(--ink-muted);
		font-size: var(--font-size-meta);
	}
	.focus-day b {
		color: var(--ink);
		font-weight: 600;
	}
	.focus-goal {
		display: flex;
		flex-direction: column;
		gap: var(--space-tight);
		box-sizing: border-box;
		inline-size: min(100%, 28rem);
		padding: var(--space-group);
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
		background: var(--surface-raised);
	}
	.focus-goal > label {
		color: var(--ink);
		font-size: var(--font-size-body);
		font-weight: 600;
	}
	.focus-goal > p {
		margin: 0;
	}
	.focus-goal > .error:empty {
		display: none;
	}
	.focus-goal > input {
		inline-size: 8rem;
	}
	.focus-goal-acts {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-inline);
	}
</style>
