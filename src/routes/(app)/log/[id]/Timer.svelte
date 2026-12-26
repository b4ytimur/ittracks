<script lang="ts">
	// A timer for a duration Metric. Stopping it adds the timed minutes to what you logged
	// so far, or replaces a value that was only prefilled (last time's value or the target).
	// The start time is kept in this browser, so the timer survives a reload or screen change,
	// and so are the mode and focus block last used with this field, so the next one starts from them.
	import { onMount } from 'svelte';
	import { blockOf, focusAt, USUAL } from '#lib/log/timer.ts';

	let {
		value = $bindable(),
		replace = false,
		target = null,
		storageKey,
		settingsKey,
		name,
		onstop
	}: {
		value: number | null | undefined;
		/** The value is a prefill, not time logged now: the timed minutes take its place. */
		replace?: boolean;
		target?: number | null;
		storageKey: string;
		/** Where the mode and focus block last used with this field are kept. */
		settingsKey?: string;
		/** The field, for screen readers: "Minutes for Reading". */
		name: string;
		/** Stopped, and the time put in. */
		onstop?: () => void;
	} = $props();

	type Mode = 'stopwatch' | 'countdown' | 'focus';
	interface Running {
		mode: Mode;
		startedAt: number;
		work: number;
		rest: number;
		rounds: number;
	}

	let running = $state<Running | null>(null);
	let now = $state(Date.now());
	let mode = $state<Mode>('stopwatch');
	let work = $state(USUAL.work);
	let rest = $state(USUAL.rest);
	let rounds = $state(USUAL.rounds);
	let chimed = $state(false);

	const read = (): Running | null => {
		try {
			return JSON.parse(localStorage.getItem(storageKey) ?? 'null');
		} catch {
			return null;
		}
	};
	const write = (r: Running | null) => {
		try {
			if (r) localStorage.setItem(storageKey, JSON.stringify(r));
			else localStorage.removeItem(storageKey);
		} catch {
			// Storage blocked: the timer still works until the page is closed.
		}
	};
	function remember() {
		if (!settingsKey) return;
		try {
			localStorage.setItem(settingsKey, JSON.stringify({ mode, work, rest, rounds }));
		} catch {
			/* storage blocked: the next timer starts from the usual */
		}
	}
	function recall() {
		if (!settingsKey) return;
		try {
			const s = JSON.parse(localStorage.getItem(settingsKey) ?? 'null');
			if (!s) return;
			if (s.mode === 'stopwatch' || s.mode === 'focus' || (s.mode === 'countdown' && target)) mode = s.mode;
			({ work, rest, rounds } = blockOf(s));
		} catch {
			/* storage blocked or unreadable: the usual */
		}
	}

	onMount(() => {
		recall();
		running = read();
		const t = setInterval(() => (now = Date.now()), 500);
		return () => clearInterval(t);
	});

	const elapsedMin = $derived(running ? (now - running.startedAt) / 60_000 : 0);

	/** Where a focus block stands: current round, phase, and work minutes done so far. */
	const focus = $derived(running?.mode === 'focus' ? focusAt(running, elapsedMin) : null);

	const countdownLeft = $derived(
		running?.mode === 'countdown' && target ? Math.max(0, target - elapsedMin) : null
	);

	$effect(() => {
		const done = (countdownLeft !== null && countdownLeft <= 0) || focus?.finished;
		if (done && !chimed) {
			chimed = true;
			navigator.vibrate?.([200, 100, 200]);
		}
	});

	function start() {
		// An emptied box reads as nothing: a focus block of no rounds would end at once and log no time.
		({ work, rest, rounds } = blockOf({ work, rest, rounds }));
		running = { mode, startedAt: Date.now(), work, rest, rounds };
		chimed = false;
		write(running);
		remember();
	}

	function stop() {
		if (!running) return;
		// A countdown is over at its end, however long after that it is stopped.
		const minutes = running.mode === 'focus' ? (focus?.workDone ?? 0) : running.mode === 'countdown' && target ? Math.min(target, elapsedMin) : elapsedMin;
		value = Math.round(((replace ? 0 : (value ?? 0)) + minutes) * 10) / 10;
		running = null;
		write(null);
		onstop?.();
	}

	function cancel() {
		running = null;
		write(null);
	}

	const clock = (min: number) => {
		const s = Math.max(0, Math.round(min * 60));
		return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
	};
</script>

<div class="timer">
	{#if running}
		<div class="face" aria-live="polite">
			{#if running.mode === 'focus' && focus}
				{#if focus.finished}
					Focus block finished
				{:else}
					{focus.working ? 'Work' : 'Break'} · round {focus.round} of {focus.rounds} · {clock(focus.phaseLeft)} left
				{/if}
			{:else if countdownLeft !== null}
				{countdownLeft > 0 ? `${clock(countdownLeft)} left` : "Time's up"}
			{:else}
				{clock(elapsedMin)}
			{/if}
		</div>
		<div class="row">
			<button type="button" onclick={stop} aria-label="{replace ? 'Stop and use this time' : 'Stop and add time'}: {name}">{replace ? 'Stop and use this time' : 'Stop and add time'}</button>
			<button type="button" onclick={cancel} aria-label="Cancel the timer for {name}">Cancel</button>
		</div>
	{:else}
		<div class="row">
			<select bind:value={mode} aria-label="Timer mode for {name}" style="width: auto">
				<option value="stopwatch">Stopwatch</option>
				{#if target}<option value="countdown">Countdown {target} min</option>{/if}
				<option value="focus">Focus block</option>
			</select>
			{#if mode === 'focus'}
				<label>Work (min) <input class="w-num" type="number" min="1" max="600" bind:value={work} /></label>
				<label>Break (min) <input class="w-num" type="number" min="0" max="600" bind:value={rest} /></label>
				<label>Rounds <input class="w-num" type="number" min="1" max="99" bind:value={rounds} /></label>
			{/if}
			<button type="button" onclick={start} aria-label="Start the timer for {name}">Start</button>
		</div>
		{#if mode === 'focus'}<p class="meta muted">Work and break take turns; Stop logs only the work minutes.</p>{/if}
	{/if}
</div>

<style>
	.timer {
		margin-top: var(--space-inline);
	}
	.face {
		font-size: var(--font-size-figure);
		font-variant-numeric: tabular-nums;
		margin-bottom: var(--space-inline);
	}
</style>
