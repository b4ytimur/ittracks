<script lang="ts">
	// The focus timer's full screen: a view of the clock (focus.svelte.ts), not the clock, so closing it changes nothing.
	// Over the page and under the band, which says what each round added, with Undo; the tab pill steps aside while it is
	// open. The habit it is for is picked at the top (or Just time); the track picks Focus, Break or Long break; the big
	// button starts, pauses and resumes; the ones under it end a round early or a break. Its ⋯ counts up instead, throws
	// a round away, or sets the lengths.
	import { tick } from 'svelte';
	import MenuButton, { type Way } from '#lib/ui/MenuButton.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { elapsed, face, lengthOf, minutesOf, roundNo, underway, unlogged, USUAL, type Aim, type Lengths } from './clock';
	import { aimsToday, breakNow, closeFocus, focus, nameOf, pauseFocus, pickAim, skipBreak, startFocus, stopFocus, switchMode, throwAway, setLengths } from './focus.svelte';

	let { shown = false, privateIds = [] }: { shown?: boolean; privateIds?: string[] } = $props();

	const clock = $derived(focus.clock);
	const now = $derived(focus.now || Date.now());
	const aim = $derived(clock?.aim ?? null);
	const name = $derived(nameOf(aim, shown));
	const status = $derived(clock?.status ?? 'idle');
	const phase = $derived(clock?.phase ?? 'focus');
	const rounds = $derived((clock?.mode ?? 'rounds') === 'rounds');
	const resting = $derived(phase !== 'focus');
	const lengths = $derived(clock?.lengths ?? USUAL);
	const len = $derived(lengthOf({ mode: clock?.mode ?? 'rounds', phase, lengths }));
	const gone = $derived(clock ? elapsed(clock, now) : 0);
	const live = $derived(clock ? unlogged(clock, now) : 0);
	const n = $derived(clock ? roundNo(clock) : 1);
	const going = $derived(!!clock && underway(clock, now));

	/** The habit's minutes today, with this round's not logged yet: "18 of 30 min", in its field's own unit. */
	const PER_MIN: Record<string, number> = { s: 60, min: 1, h: 1 / 60 };
	const amount = (v: number) => String(Math.round(v * 10) / 10);
	const progress = $derived.by(() => {
		if (!aim) return '';
		const v = aim.value + minutesOf(live) * (PER_MIN[aim.unit] ?? 1);
		return `${amount(v)}${aim.target !== null ? ` of ${amount(aim.target)}` : ''} ${aim.unit}${aim.target !== null && v >= aim.target ? ' ✓' : ''}`;
	});

	const clockText = $derived(status === 'ready' ? face(lengths.focus * 60) : rounds || resting ? face(len - gone) : face(gone));
	const clockSay = $derived(`${clockText} ${resting ? 'of the break left' : rounds ? `left in round ${n}` : 'so far'}`);
	const share = $derived(status === 'ready' || !Number.isFinite(len) ? 0 : Math.min(1, gone / len));
	const sub = $derived.by(() => {
		if (!rounds && !resting) return status === 'idle' ? 'Counts up until you stop' : status === 'paused' ? 'Paused' : aim ? `Stop adds the minutes to ${name}` : 'Stop says how long it was';
		if (status === 'ready') return `Break over · round ${n} is ready`;
		if (resting) return `${phase === 'long' ? 'Long break' : 'Break'}${status === 'paused' ? ' paused' : ''} · round ${clock?.done ?? 0} ${clock?.kept ? 'logged' : 'not logged'}`;
		if (status === 'paused') return `Paused · round ${n} of ${lengths.rounds}`;
		const reached = aim?.target !== null && aim !== null && aim.value < aim.target && aim.value + minutesOf(live) * (PER_MIN[aim.unit] ?? 1) >= aim.target;
		return `Round ${n} of ${lengths.rounds}${status === 'idle' ? ' · press Start' : reached ? ' · target reached' : ''}`;
	});
	const bigLabel = $derived(status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : status === 'ready' ? `Start round ${n}` : resting ? 'Start round' : 'Start');
	const big = () => (status === 'running' ? pauseFocus() : startFocus());

	type Act = { label: string; run: () => void };
	const acts = $derived.by((): Act[] => {
		if (!resting && going) return [{ label: 'Stop and log', run: stopFocus }, ...(rounds ? [{ label: 'Skip to break', run: () => breakNow() }] : [])];
		if (resting) return [{ label: 'Skip break', run: skipBreak }, { label: 'End session', run: stopFocus }];
		if (status === 'ready') return [{ label: 'End session', run: stopFocus }];
		return [];
	});

	let setting = $state(false);
	const ways = $derived.by((): Way[] => [
		{ label: `${rounds ? 'Count up instead' : 'Count down in rounds'}${!resting && minutesOf(live) >= 1 ? ` (logs the ${minutesOf(live)} min so far)` : ''}`, onselect: switchMode },
		...(going ? [{ label: 'Throw away this round', onselect: throwAway }] : []),
		{ label: `Lengths: ${lengths.focus}, ${lengths.break} and ${lengths.long} min…`, onselect: () => void (setting = true) }
	]);

	const phases = [
		{ value: 'focus' as const, label: 'Focus' },
		{ value: 'break' as const, label: 'Break' },
		{ value: 'long' as const, label: 'Long break' }
	];
	const toPhase = (p: 'focus' | 'break' | 'long') => (p === phase ? undefined : p === 'focus' ? skipBreak() : breakNow(p));

	// ----- The picker: today's habits that log time, then Just time -----
	let picking = $state(false);
	let aims = $state<(Aim & { done: boolean })[] | null>(null);
	let failed = $state(false);
	let opener = $state<HTMLElement>();
	async function openPicker() {
		picking = true;
		failed = false;
		const got = await aimsToday(privateIds);
		if (got) aims = got;
		else failed = true;
		await tick();
		document.querySelector<HTMLElement>('.focus-sheet [aria-pressed="true"], .focus-sheet .focus-option')?.focus();
	}
	function closePicker() {
		picking = false;
		opener?.focus();
	}
	function choose(a: (Aim & { done?: boolean }) | null) {
		pickAim(a && { habitId: a.habitId, occurrence: a.occurrence, date: a.date, name: a.name, private: a.private, value: a.value, target: a.target, unit: a.unit });
		closePicker();
	}
	const meta = (a: Aim & { done: boolean }) =>
		`${amount(a.value)}${a.target !== null ? ` of ${amount(a.target)}` : ''} ${a.unit} today${a.done ? ' · done' : ''}`;
	const note = $derived(
		!resting && going && minutesOf(live) >= 1 && aim
			? `Picking another habit logs the ${minutesOf(live)} min so far to ${name}; the round goes on for the new one.`
			: 'Today’s habits that log time.'
	);

	// ----- Lengths -----
	function changeLength(k: keyof Lengths, raw: string) {
		const v = Math.round(Number(raw));
		if (Number.isFinite(v) && v >= 1 && v <= (k === 'rounds' ? 12 : 180)) setLengths({ ...lengths, [k]: v });
	}

	// ----- Open: the page under it is out of reach, focus starts on the big button and goes back where it came from -----
	let screen = $state<HTMLElement>();
	let from: HTMLElement | null = null;
	$effect(() => {
		if (!focus.open) return;
		from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const main = document.querySelector('main');
		main?.setAttribute('inert', '');
		void tick().then(() => screen?.querySelector<HTMLElement>('.focus-go')?.focus());
		return () => {
			main?.removeAttribute('inert');
			setting = false;
			picking = false;
			(from?.isConnected ? from : document.querySelector<HTMLElement>('.focus-tab'))?.focus();
		};
	});
	function keys(e: KeyboardEvent) {
		if (e.key !== 'Escape' || e.defaultPrevented) return;
		e.preventDefault();
		if (picking) closePicker();
		else if (setting) setting = false;
		else closeFocus();
	}
</script>

{#if focus.open}
	<!-- Not a modal <dialog>: that would stand over the band, which says what each round logged. The page is inert instead. -->
	<div class="focus-screen" role="dialog" aria-modal="true" aria-label="Focus timer" bind:this={screen} onkeydown={keys} tabindex="-1">
		<div class="focus-top">
			<button type="button" class="quiet glyph" aria-label="Close; the timer keeps going" onclick={closeFocus}
				><svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg></button
			>
			<button type="button" class="focus-pick" aria-haspopup="dialog" aria-expanded={picking} bind:this={opener} onclick={openPicker}
				><span class="focus-name">{name}</span>{#if progress}<span class="meta num">{progress}</span>{/if}<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"
					><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg
				></button
			>
			<MenuButton label="More for the timer" items={ways} />
		</div>

		<div class="focus-body">
			{#if rounds}
				<Segmented label="Phase" options={phases} value={phase} onchange={toPhase} />
			{:else}
				<p class="meta focus-mode">Counting up · no rounds</p>
			{/if}
			<p class="focus-clock num" class:rest={resting} class:held={status === 'paused' || status === 'ready'} role="timer" aria-label={clockSay}>{clockText}</p>
			<progress class="focus-bar" class:rest={resting} max="1000" value={Math.round(share * 1000)} aria-hidden="true"></progress>
			<p class="focus-sub" aria-live="polite">{sub}</p>
			<button type="button" class="primary focus-go" onclick={big}>{bigLabel}</button>
			<div class="focus-acts">
				{#each acts as a (a.label)}<button type="button" onclick={a.run}>{a.label}</button>{/each}
			</div>
			{#if setting}
				<fieldset class="focus-lengths">
					<legend>Lengths, in minutes</legend>
					{#each [['focus', 'Focus'], ['break', 'Break'], ['long', 'Long break'], ['rounds', 'Rounds before a long break']] as [k, l] (k)}
						<label
							>{l}
							<input class="w-num num" type="number" inputmode="numeric" min="1" max={k === 'rounds' ? 12 : 180} value={lengths[k as keyof Lengths]} onchange={(e) => changeLength(k as keyof Lengths, e.currentTarget.value)} /></label
						>
					{/each}
					<button type="button" class="quiet" onclick={() => (setting = false)}>Done</button>
				</fieldset>
			{/if}
		</div>

		{#if picking}
			<div class="focus-scrim" aria-hidden="true" onclick={closePicker}></div>
			<div class="focus-sheet" role="dialog" aria-label="What is this time for?">
				<p class="focus-ask">What is this time for?</p>
				{#if failed}
					<p class="meta">Today’s habits can’t be reached right now. <button type="button" class="link" onclick={openPicker}>Try again</button></p>
				{:else if !aims}
					<p class="meta">Looking at today…</p>
				{:else}
					{#each aims as a (a.occurrence)}
						<button type="button" class="focus-option" aria-pressed={aim?.occurrence === a.occurrence} onclick={() => choose(a)}
							><span class="focus-radio" aria-hidden="true"></span><span class="focus-option-words"><b>{nameOf(a, shown)}</b><span class="meta">{meta(a)}</span></span></button
						>
					{/each}
					{#if !aims.length}<p class="meta">None of today’s habits logs time yet. A habit with a time field (in minutes) shows here.</p>{/if}
				{/if}
				<button type="button" class="focus-option" aria-pressed={!aim} onclick={() => choose(null)}
					><span class="focus-radio" aria-hidden="true"></span><span class="focus-option-words"><b>Just time</b><span class="meta">Logged to nothing</span></span></button
				>
				<p class="meta">{note}</p>
			</div>
		{/if}
	</div>
{/if}

<style>
	/* The whole window under the band, on the page's own ground (its dots too). */
	.focus-screen {
		position: fixed;
		inset: 0;
		z-index: calc(var(--z-band) - 1);
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		padding: var(--space-group) var(--space-group) var(--tabbar-clear);
		overflow-y: auto;
		color: var(--ink);
		background-color: var(--surface-page);
		background-image: var(--ground-dots);
		background-size: var(--ground-pitch) var(--ground-pitch);
		outline: none;
	}
	/* Positioned: the ⋯ menu hangs from this row. */
	.focus-top {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-inline);
		inline-size: 100%;
		max-inline-size: 40rem;
		margin-inline: auto;
	}
	.focus-pick {
		min-inline-size: 0;
		max-inline-size: 100%;
		gap: var(--space-inline);
		font-weight: 600;
	}
	.focus-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.focus-pick > .meta {
		font-weight: 400;
		white-space: nowrap;
	}
	.focus-body {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-group);
		margin-block: auto;
		padding-block: var(--space-section);
	}
	.focus-mode {
		margin: 0;
		line-height: var(--target-min);
	}
	.focus-clock {
		margin: 0;
		/* the figure type, two to nearly five times over: as wide as a phone allows, never more than a laptop needs */
		font-size: clamp(calc(2 * var(--font-size-figure-lg)), 24vw, calc(4.875 * var(--font-size-figure-lg)));
		line-height: 1;
		font-weight: 600;
		letter-spacing: -0.03em;
	}
	.focus-clock.rest {
		color: var(--good);
	}
	.focus-clock.held {
		color: var(--ink-muted);
	}
	.focus-bar {
		--bar-fill: var(--accent);
		inline-size: min(100%, 28rem);
	}
	.focus-bar.rest {
		--bar-fill: var(--good);
	}
	.focus-sub {
		margin: 0;
		color: var(--ink-muted);
		font-size: var(--font-size-meta);
		text-align: center;
	}
	.focus-go {
		min-inline-size: 12.5rem;
		min-block-size: var(--target-act);
		font-size: var(--font-size-card-title);
		font-weight: 700;
	}
	.focus-acts {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--space-inline);
		min-block-size: var(--control-md);
	}
	.focus-lengths {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: var(--space-inline) var(--space-group);
		margin: 0;
		padding: var(--space-group);
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
		background: var(--surface-raised);
	}
	.focus-lengths > legend {
		font-weight: 600;
	}
	.focus-lengths > label {
		display: contents;
	}
	.focus-lengths > button {
		grid-column: 1 / -1;
		justify-self: end;
	}

	/* The picker: a sheet from the bottom on a phone, a panel in the middle on a wide screen. */
	.focus-scrim {
		position: fixed;
		inset: 0;
		z-index: 1;
		background: var(--scrim);
	}
	.focus-sheet {
		position: fixed;
		inset: auto 0 0;
		z-index: 2;
		display: flex;
		flex-direction: column;
		gap: var(--space-inline);
		max-block-size: 80dvh;
		overflow-y: auto;
		box-sizing: border-box;
		padding: var(--space-group) var(--space-group) calc(var(--space-section) + env(safe-area-inset-bottom));
		background: var(--surface-raised);
		border: 1px solid var(--line);
		border-block-end: 0;
		border-radius: var(--radius-card) var(--radius-card) 0 0;
		box-shadow: var(--shadow-popover);
	}
	@media (min-width: 40rem) {
		.focus-sheet {
			inset: 15dvh auto auto 50%;
			inline-size: 28rem;
			translate: -50% 0;
			border-block-end: 1px solid var(--line);
			border-radius: var(--radius-card);
			padding-block-end: var(--space-group);
		}
	}
	.focus-sheet > p {
		margin: 0;
	}
	.focus-ask {
		font-size: var(--font-size-card-title);
		font-weight: 700;
	}
	.focus-option {
		justify-content: flex-start;
		gap: var(--space-group);
		min-block-size: var(--target-act);
		padding: var(--space-tight) var(--space-group);
		text-align: start;
		background: transparent;
		border-color: var(--line);
	}
	.focus-option[aria-pressed='true'] {
		border-color: var(--line-chosen);
		box-shadow: var(--chosen-shadow);
	}
	.focus-radio {
		flex: none;
		inline-size: 1.125rem;
		block-size: 1.125rem;
		box-sizing: border-box;
		border: 1.5px solid var(--line-control);
		border-radius: 50%;
	}
	.focus-option[aria-pressed='true'] > .focus-radio {
		border: 5px solid var(--ink);
	}
	.focus-option-words {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
	}
	.focus-option-words > b {
		font-weight: 600;
	}
</style>
