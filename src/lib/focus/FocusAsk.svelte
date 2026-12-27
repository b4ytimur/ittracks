<script lang="ts">
	// Where focus time goes (focus.svelte.ts asked). Stop and log on focus time asks "Where do these 25 minutes go?": one
	// of today's habits that log time, Focus time (the default: no habit, kept in History, never on Today), or Don't keep
	// them; Esc or a tap outside keeps them as focus time. Give it to… on a stretch of it (the band, History) asks "Give
	// these 18 min to…": one of that day's habits; closed, it stays focus time. A modal sheet from the bottom on a phone,
	// a panel in the middle on a wide screen, as the timer's picker is; focus goes back where it came from.
	import { tick } from 'svelte';
	import { timeIn } from '#lib/engine/day.ts';
	import Said from '#lib/private/Said.svelte';
	import type { Aim } from './clock';
	import { aimsOn, answerStop, asked, giveTo, nameOf, type Asked, type Seen } from './focus.svelte';

	let { shown = false, privateIds = [] }: { shown?: Seen; privateIds?: string[] } = $props();

	const uid = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let aims = $state<(Aim & { done: boolean })[] | null>(null);
	let today = $state(false);
	let failed = $state(false);
	let from: HTMLElement | null = null;

	const a = $derived(asked.now);
	const minutes = $derived(a?.line.minutes ?? 0);
	const end = $derived(a?.line.end ?? 0);
	const title = $derived(a?.kind === 'stop' ? minutes === 1 ? 'Where does this minute go?' : `Where do these ${minutes} minutes go?` : `Give these ${minutes} min to…`);
	const when = $derived(`${timeIn(undefined, new Date(end - minutes * 60_000))}–${timeIn(undefined, new Date(end))} · ${a?.kind === 'stop' ? 'stopped' : 'focus time'}`);

	const amount = (v: number) => String(Math.round(v * 10) / 10);
	const metaOf = (h: Aim & { done: boolean }) => `${amount(h.value)}${h.target !== null ? ` of ${amount(h.target)}` : ''} ${h.unit}${today ? ' today' : ''}${h.done ? ' · done' : ''}`;

	/** The day's habits that log time: today's for a stop, the stretch's own day for a give. */
	async function load(x: Asked) {
		failed = false;
		aims = null;
		const got = await aimsOn(privateIds, x.kind === 'give' ? x.line.date : '');
		if (asked.now !== x) return;
		if (!got) return void (failed = true);
		aims = got.aims;
		today = x.kind === 'stop' || !x.line.date || got.date === x.line.date;
		await tick();
		// The answer a closed sheet gives (Focus time) has focus, so Enter keeps it; a give starts on the first habit.
		(dialog?.querySelector<HTMLElement>('.fa-chosen') ?? dialog?.querySelector<HTMLElement>('.fa-option'))?.focus();
	}

	$effect(() => {
		const x = asked.now;
		if (!x || !dialog) return;
		from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		if (!dialog.open) dialog.showModal();
		dialog.focus();
		void load(x);
		return () => {
			// The timer's own button where the press came from, if it is gone (Stop and log becomes Start).
			(from?.isConnected && from !== document.body ? from : document.querySelector<HTMLElement>('.focus-screen .focus-go'))?.focus();
		};
	});

	/** Closed with no answer: a stopped round stays focus time; a stretch stays as it was (and the band says so again). */
	function away() {
		const x = asked.now;
		if (x?.kind === 'stop') return answerStop(x, 'focus');
		asked.now = null;
		if (x?.kind === 'give') x.back?.();
	}
	function pick(h: Aim) {
		const x = asked.now;
		const aim: Aim = { habitId: h.habitId, occurrence: h.occurrence, date: h.date, name: h.name, private: h.private, value: h.value, target: h.target, unit: h.unit, parts: h.parts, splitBy: h.splitBy };
		if (x?.kind === 'stop') answerStop(x, aim);
		else if (x?.kind === 'give') void giveTo(x.line, aim);
	}
</script>

{#if a}
	<!-- A tap on the scrim closes it: the dialog's own box is all .fa-body, so only the backdrop is the dialog itself. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<dialog
		bind:this={dialog}
		class="fa-sheet"
		aria-labelledby="{uid}-t"
		aria-describedby="{uid}-m"
		tabindex="-1"
		oncancel={(e) => {
			e.preventDefault();
			away();
		}}
		onclick={(e) => e.target === dialog && away()}
	>
		<div class="fa-body">
			<h2 class="fa-title" id="{uid}-t">{title}</h2>
			<p class="meta num" id="{uid}-m">{when}</p>
			{#if failed}
				<p class="meta">The day’s habits can’t be reached right now. <button type="button" class="link" onclick={() => asked.now && load(asked.now)}>Try again</button></p>
			{:else if !aims}
				<p class="meta">Looking at the day…</p>
			{:else}
				{#each aims as h (h.occurrence)}
					<button type="button" class="fa-option" onclick={() => pick(h)}
						><span class="fa-words"><b><Said text={nameOf(h, shown)} /></b><span class="meta">{metaOf(h)}</span></span></button
					>
				{/each}
				{#if !aims.length}<p class="meta">None of {today ? 'today’s' : 'that day’s'} habits logs time. A habit with a time field (in minutes) shows here.</p>{/if}
			{/if}
			{#if a.kind === 'stop'}
				<div class="fa-sep" aria-hidden="true"></div>
				<button type="button" class="fa-option fa-chosen" onclick={away}
					><span class="fa-dot" aria-hidden="true"></span><span class="fa-words"><b>Focus time</b><span class="meta">No habit · kept in History, not on Today</span></span></button
				>
				<button type="button" class="quiet fa-quiet" onclick={() => a.kind === 'stop' && answerStop(a, 'none')}>Don’t keep them</button>
			{:else}
				<button type="button" class="quiet fa-quiet" onclick={away}>Keep it as focus time</button>
			{/if}
		</div>
	</dialog>
{/if}

<style>
	/* A sheet from the bottom on a phone, a panel in the middle on a wide screen: the timer's picker (FocusScreen). */
	.fa-sheet {
		margin: auto 0 0;
		inline-size: 100vw;
		max-inline-size: 100vw;
		max-block-size: 80dvh;
		box-sizing: border-box;
		padding: 0;
		border: 1px solid var(--line);
		border-block-end: 0;
		border-radius: var(--radius-card) var(--radius-card) 0 0;
		background: var(--surface-raised);
		color: var(--ink);
		box-shadow: var(--shadow-popover);
		outline: none;
	}
	.fa-sheet::backdrop {
		background: var(--scrim);
	}
	@media (min-width: 40rem) {
		.fa-sheet {
			margin: 15dvh auto auto;
			inline-size: 28rem;
			border-block-end: 1px solid var(--line);
			border-radius: var(--radius-card);
		}
	}
	/* Forced colours drop the shadow; the edge stays. */
	@media (forced-colors: active) {
		.fa-sheet {
			border: 1px solid CanvasText;
		}
	}
	.fa-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-inline);
		padding: var(--space-group) var(--space-group) calc(var(--space-section) + env(safe-area-inset-bottom));
	}
	@media (min-width: 40rem) {
		.fa-body {
			padding-block-end: var(--space-group);
		}
	}
	.fa-body > p {
		margin: 0;
	}
	.fa-title {
		margin: 0;
		font-size: var(--font-size-card-title);
		font-weight: 700;
	}
	.fa-option {
		justify-content: flex-start;
		gap: var(--space-group);
		min-block-size: var(--target-act);
		padding: var(--space-tight) var(--space-group);
		text-align: start;
		background: transparent;
		border-color: var(--line);
	}
	/* The answer a closed sheet gives: Focus time. */
	.fa-chosen {
		border-color: var(--line-chosen);
		box-shadow: var(--chosen-shadow);
	}
	.fa-words {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
	}
	.fa-words > b {
		font-weight: 600;
	}
	.fa-dot {
		flex: none;
		inline-size: 0.5rem;
		block-size: 0.5rem;
		border-radius: 50%;
		background: var(--accent);
	}
	.fa-sep {
		flex: none;
		block-size: 1px;
		margin-block: var(--space-tight);
		background: var(--line);
	}
	.fa-quiet {
		align-self: flex-start;
	}
</style>
