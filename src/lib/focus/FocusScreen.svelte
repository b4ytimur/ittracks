<script lang="ts">
	// The focus timer's full screen: a view of the clock (focus.svelte.ts), not the clock, so closing it changes nothing.
	// Over the page and under the band, which says what each round added, with Undo; the tab pill steps aside while it is
	// open. The habit it is for is picked at the top (or Focus time, for no habit); the track picks Focus, Break or Long break; the big
	// button starts, pauses and resumes; the ones under it end a round early or a break. Its ⋯ counts up instead, throws
	// a round away, or sets the lengths. Under it all, what the timer counted today and the goal for the day (FocusDay). On a keyboard: Space pauses and resumes, 1 to 9 pick a part, B skips to a break,
	// Esc closes. While a round runs on a phone or a tablet, the screen stays awake. While the clock runs on another
	// device it says so, and any press here moves it here.
	import { tick } from 'svelte';
	import MenuButton, { type Way } from '#lib/ui/MenuButton.svelte';
	import { deviceWords, elapsed, face, goalSaid, GRACE, lengthOf, minutesOf, notSplit, partMinutes, partName, roundNo, spanSaid, STILL, stillThere, underway, unlogged, USUAL, type Aim, type Lengths } from './clock';
	import {
		asked as focusAsked,
		aimsOn,
		awayKind,
		breakNow,
		closeFocus,
		counted,
		focus,
		moveHere,
		myKind,
		nameOf,
		pauseFocus,
		pickAim,
		pickPart,
		skipBreak,
		splitTime,
		startFocus,
		stillHere,
		stopAtAsk,
		stopFocus,
		switchMode,
		throwAway,
		setLengths,
		type Seen
	} from './focus.svelte';
	import FocusDay from './FocusDay.svelte';
	import { saveSetting } from '#lib/settings/save.ts';
	import Said from '#lib/private/Said.svelte';
	import { scrambleOf } from '#lib/private/scramble.ts';

	/** `goal`: the minutes of focus a day is to have, over everything; null: none (a setting, focusGoal). */
	let { shown = false, privateIds = [], goal = null }: { shown?: Seen; privateIds?: string[]; goal?: number | null } = $props();

	const clock = $derived(focus.clock);
	const now = $derived(focus.now || Date.now());
	/** What the time is for; time for a private habit nothing is to be seen of looks like time for none. */
	const aim = $derived(clock?.aim?.private && shown === 'quiet' ? null : (clock?.aim ?? null));
	const name = $derived(nameOf(aim, shown));
	const status = $derived(clock?.status ?? 'idle');
	const phase = $derived(clock?.phase ?? 'focus');
	const rounds = $derived((clock?.mode ?? 'rounds') === 'rounds');
	const resting = $derived(phase !== 'focus');
	const lengths = $derived(clock?.lengths ?? USUAL);
	const len = $derived(lengthOf({ mode: clock?.mode ?? 'rounds', phase, lengths, own: clock?.own }));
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
	// ----- The parts of the habit's time (lib/parts.ts), each a tile with its own play -----
	const parts = $derived(aim?.parts ?? null);
	/** A private habit's parts are named by their scramble while private habits are hidden. */
	const hidden = $derived(!!aim?.private && !shown);
	const partLabel = (o: { id: string; name: string }) => (hidden || !o.name ? scrambleOf(o.id) : o.name);
	const part = $derived(aim && partName(clock) ? (hidden ? scrambleOf(clock!.part!) : partName(clock)) : null);
	const perMin = $derived(PER_MIN[aim?.unit ?? 'min'] ?? 1);
	const partTimes = $derived(clock ? partMinutes(clock, now, perMin) : {});
	const tiles = $derived(
		(parts?.options ?? []).map((o) => {
			const on = clock?.part === o.id;
			const run = on && !resting && status === 'running';
			const held = on && !resting && status === 'paused';
			const next = on && (resting || status === 'idle' || status === 'ready');
			const mins = partTimes[o.id] ?? 0;
			const time = mins > 0 ? face(mins * 60) : '–';
			return {
				id: o.id,
				name: partLabel(o),
				time: next && resting ? `next · ${time}` : time,
				state: run ? 'run' : held ? 'held' : next ? 'next' : mins > 0 ? 'had' : '',
				run,
				on,
				say: `${partLabel(o)}, ${Math.round(mins)} min today${run ? ', on now: press to pause' : held ? ', paused: press to go on' : next ? ', next' : ''}`
			};
		})
	);
	/** Time today that no part had: what the field holds less the parts, and the round's own. */
	const unsplit = $derived.by(() => {
		if (!parts || !clock) return 0;
		const logged = aim!.value / perMin - Object.values(parts.split).reduce((a, b) => a + b, 0) / perMin;
		return Math.max(0, logged * 60) + notSplit(clock, now);
	});
	const unsplitHint = $derived(
		!resting && status === 'running' && !clock?.part ? (gone <= GRACE && !clock?.logged ? ' · tap a part now and it takes this time' : ' · tap what you are on') : ' · give it a part on the log'
	);
	// "Split the time by What…": asked once, here, before the Choice picks several.
	let asking = $state<{ metricId: string; name: string } | null>(null);
	async function letSplit() {
		if (asking && (await splitTime(asking.metricId))) asking = null;
	}

	const sub = $derived.by(() => {
		if (!rounds && !resting) return status === 'idle' ? 'Counts up until you stop' : status === 'paused' ? 'Paused' : part ? `Counting up · ${part}` : aim ? `Stop adds the minutes to ${name}` : 'Stop asks where the minutes go';
		if (status === 'ready') return `Break over · round ${n} is ready${part ? ` · ${part}` : ''}`;
		// A break taken before any round says nothing of rounds.
		if (resting) return `${phase === 'long' ? 'Long break' : 'Break'}${status === 'paused' ? ' paused' : ''}${clock?.done ? ` · round ${clock.done} ${clock.kept ? (aim ? 'logged' : 'kept as focus time') : aim ? 'not logged' : 'not kept'}` : ''}`;
		if (status === 'paused') return `Paused · round ${n} of ${lengths.rounds}${part ? ` · ${part}` : ''}`;
		const reached = aim?.target !== null && aim !== null && aim.value < aim.target && aim.value + minutesOf(live) * (PER_MIN[aim.unit] ?? 1) >= aim.target;
		if (status === 'idle') return `Round ${n} of ${lengths.rounds} · press Start${parts ? ', or the part you begin with' : ''}`;
		return `Round ${n} of ${lengths.rounds}${part ? ` · ${part}` : parts ? ' · not split yet' : ''}${reached ? ' · target reached' : ''}`;
	});
	const bigLabel = $derived(status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : status === 'ready' ? `Start round ${n}` : resting ? 'Start round' : 'Start');
	/** The device it runs on, when that isn't this one: "your phone". */
	const away = $derived.by(() => {
		const kind = awayKind();
		return kind && deviceWords(kind, myKind());
	});
	/** Counting up for three hours: still there? No stops it where it asked. */
	const asked = $derived(stillThere(clock, now));
	const askedAt = $derived(clock ? face(clock.still + STILL) : '');
	const big = () => (status === 'running' ? pauseFocus() : startFocus());

	type Act = { label: string; run: () => void; keys?: string };
	const acts = $derived.by((): Act[] => {
		if (!resting && going) return [{ label: 'Stop and log', run: stopFocus }, ...(rounds ? [{ label: 'Skip to break', run: () => breakNow(), keys: 'B' }] : [])];
		if (resting) return [{ label: 'Skip break', run: skipBreak }, { label: 'End session', run: stopFocus }];
		if (status === 'ready') return [{ label: 'End session', run: stopFocus }];
		return [];
	});

	// ----- All of today: what the timer counted, this round's time so far with it, and the goal -----
	/** Time for a private habit nothing is to be seen of isn't in the total, here or once it is logged. */
	const today = $derived(counted.minutes === null ? null : counted.minutes + (clock?.aim && !aim ? 0 : minutesOf(live)));
	let aiming = $state(false);
	const saveGoal = (next: number | null) => saveSetting({ focusGoal: next }, () => ({ focusGoal: goal }), next === null ? 'No goal for the day any more.' : `Goal for the day: ${goalSaid(next)} of focus.`);

	let setting = $state(false);
	const ways = $derived.by((): Way[] => [
		{ label: `${rounds ? 'Count up instead' : 'Count down in rounds'}${!resting && minutesOf(live) >= 1 ? ` (logs the ${minutesOf(live)} min so far)` : ''}`, onselect: switchMode },
		...(going ? [{ label: 'Throw away this round', onselect: throwAway }] : []),
		{ label: `Lengths: ${lengths.focus}, ${lengths.break} and ${lengths.long} min…`, onselect: () => void (setting = true) },
		...(!parts && !hidden ? (aim?.splitBy ?? []).map((by) => ({ label: `Split the time by ${by.name}…`, onselect: () => void (asking = by) })) : [])
	]);

	const phases = [
		{ value: 'focus' as const, label: 'Focus' },
		{ value: 'break' as const, label: 'Break' },
		{ value: 'long' as const, label: 'Long break' }
	];
	const toPhase = (p: 'focus' | 'break' | 'long') => (p === phase ? undefined : p === 'focus' ? skipBreak() : breakNow(p));

	// ----- The picker: today's habits that log time, then Focus time -----
	let picking = $state(false);
	let aims = $state<(Aim & { done: boolean })[] | null>(null);
	/** Today's focus time so far, in minutes, as the server has it. */
	let focusToday = $state(0);
	let failed = $state(false);
	let opener = $state<HTMLElement>();
	async function openPicker() {
		picking = true;
		failed = false;
		const got = await aimsOn(privateIds);
		if (got) [aims, focusToday] = [got.aims, got.focus];
		else failed = true;
		await tick();
		// On what it is for now, so Enter keeps it.
		(document.querySelector<HTMLElement>('.focus-sheet [aria-pressed="true"]') ?? document.querySelector<HTMLElement>('.focus-sheet .focus-option'))?.focus();
	}
	async function closePicker() {
		picking = false;
		// The timer under it is within reach again once this is drawn.
		await tick();
		opener?.focus();
	}
	function choose(a: (Aim & { done?: boolean }) | null) {
		pickAim(a && { habitId: a.habitId, occurrence: a.occurrence, date: a.date, name: a.name, private: a.private, value: a.value, target: a.target, unit: a.unit, parts: a.parts, splitBy: a.splitBy });
		void closePicker();
	}
	const meta = (a: Aim & { done: boolean }) =>
		`${amount(a.value)}${a.target !== null ? ` of ${amount(a.target)}` : ''} ${a.unit} today${a.done ? ' · done' : ''}`;
	const note = $derived(
		!resting && going && minutesOf(live) >= 1
			? aim
				? `Picking another habit logs the ${minutesOf(live)} min so far to ${name}; the round goes on for the new one.`
				: `Picking a habit gives it the ${minutesOf(live)} min so far; the round goes on for it.`
			: 'Today’s habits that log time; Focus time is for no habit, kept in History.'
	);

	// ----- Lengths -----
	function changeLength(k: keyof Lengths, raw: string) {
		const v = Math.round(Number(raw));
		if (Number.isFinite(v) && v >= 1 && v <= (k === 'rounds' ? 12 : 180)) setLengths({ ...lengths, [k]: v });
	}

	const toBig = () => screen?.querySelector<HTMLElement>('.focus-go')?.focus();
	// A button that went away once pressed (Skip to break, Done under Lengths) hands focus to the big one, so the keys and
	// a screen reader stay on the timer.
	$effect(() => {
		void [status, phase, rounds, going, asked, asking, setting, aiming, picking, away];
		if (!focus.open) return;
		void tick().then(() => {
			if (focus.open && !focusAsked.now && (document.activeElement === document.body || !document.activeElement)) toBig();
		});
	});
	$effect(() => {
		if (setting) void tick().then(() => screen?.querySelector<HTMLElement>('.focus-lengths input')?.focus());
	});

	// ----- Open: the page under it is out of reach, focus starts on the big button and goes back where it came from -----
	let screen = $state<HTMLElement>();
	let from: HTMLElement | null = null;
	$effect(() => {
		if (!focus.open) return;
		from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const main = document.querySelector('main');
		main?.setAttribute('inert', '');
		void tick().then(toBig);
		return () => {
			main?.removeAttribute('inert');
			setting = false;
			picking = false;
			asking = null;
			aiming = false;
			(from?.isConnected ? from : (document.querySelector<HTMLElement>('.focus-pin > .focus-tab') ?? document.querySelector<HTMLElement>('.titlebar > .focus-tab')))?.focus();
		};
	});
	// ----- While a round runs on a phone or a tablet with this open, the screen stays awake -----
	$effect(() => {
		if (!focus.open || status !== 'running' || phase !== 'focus' || away || myKind() === 'computer' || !('wakeLock' in navigator)) return;
		let lock: WakeLockSentinel | null = null;
		let done = false;
		const ask = async () => {
			if (done || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
			try {
				lock = await navigator.wakeLock.request('screen');
				if (done) void lock.release();
			} catch {
				/* refused (low battery, a setting): the screen sleeps as usual */
			}
		};
		void ask();
		// The browser lets it go while the page is hidden: asked again when it shows.
		const again = () => void ask();
		document.addEventListener('visibilitychange', again);
		return () => {
			done = true;
			document.removeEventListener('visibilitychange', again);
			void lock?.release().catch(() => {});
		};
	});

	// ----- Keys: Space pauses and resumes, 1 to 9 pick a part, B skips to a break, Esc closes -----
	function keys(e: KeyboardEvent) {
		if (!focus.open || focusAsked.now || e.defaultPrevented) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			if (picking) void closePicker();
			else if (setting) setting = false;
			else if (asking) asking = null;
			else if (aiming) aiming = false;
			else closeFocus();
			return;
		}
		if (e.altKey || e.ctrlKey || e.metaKey || picking) return;
		const at = e.target instanceof Element ? e.target : null;
		if (at?.closest('input, textarea, select, [contenteditable], [role="menu"]')) return;
		if (e.key === ' ') {
			// On a button, Space presses that button.
			if (at?.closest('button, a')) return;
			e.preventDefault();
			big();
		} else if (/^[1-9]$/.test(e.key) && tiles[Number(e.key) - 1]) {
			e.preventDefault();
			pickPart(tiles[Number(e.key) - 1].id);
		} else if ((e.key === 'b' || e.key === 'B') && rounds && !resting && going) {
			e.preventDefault();
			breakNow();
		}
	}
	/** The keys, said under it where there is a keyboard. */
	const keysSaid = $derived(['Space pauses', ...(tiles.length ? [`1–${Math.min(9, tiles.length)} pick a part`] : []), ...(rounds ? ['B skips to a break'] : []), 'Esc closes'].join(' · '));
</script>

<!-- On the window: a press on the band beside it, or on nothing, still counts as the timer's. -->
<svelte:window onkeydown={keys} />

{#if focus.open}
	<!-- Not a modal <dialog>: that would stand over the band, which says what each round logged. The page is inert instead. -->
	<div class="focus-screen" role="dialog" aria-modal="true" aria-label="Focus timer" bind:this={screen} tabindex="-1">
		<!-- Under the picker, nothing here can be reached: Tab stays on its choices and the band. -->
		<div class="focus-top" inert={picking}>
			<button type="button" class="quiet glyph" aria-label="Close; the timer keeps going" onclick={closeFocus}
				><svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg></button
			>
			<button type="button" class="focus-pick" aria-haspopup="dialog" aria-expanded={picking} bind:this={opener} onclick={openPicker}
				><span class="focus-name"><Said text={name} /></span>{#if progress}<span class="meta num">{progress}</span>{/if}<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"
					><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg
				></button
			>
			<MenuButton label="More for the timer" items={ways} />
		</div>

		<div class="focus-body" inert={picking}>
			{#if away}
				<p class="focus-away">On {away}: its rounds log there. <button type="button" class="link" onclick={moveHere}>Run it here</button></p>
			{/if}
			{#if rounds}
				<!-- Buttons, not one choice the arrow keys move: picking one ends the round or break that runs. -->
				<div class="chips" role="group" aria-label="Phase">
					{#each phases as p (p.value)}<button type="button" class="toggle" aria-pressed={p.value === phase} onclick={() => toPhase(p.value)}>{p.label}</button>{/each}
				</div>
			{:else}
				<p class="meta focus-mode">Counting up · no rounds</p>
			{/if}
			<p class="focus-clock num" class:rest={resting} class:held={status === 'paused' || status === 'ready'} role="timer" aria-label={clockSay}>{clockText}</p>
			<progress class="focus-bar" class:rest={resting} max="1000" value={Math.round(share * 1000)} aria-hidden="true"></progress>
			<p class="focus-sub" aria-live="polite">{sub}</p>
			{#if asked}
				<div class="focus-ask-split" role="group" aria-labelledby="focus-still-q">
					<p id="focus-still-q"><b>Still there?</b></p>
					<p class="meta">It has counted up for {Math.floor(((clock?.still ?? 0) + STILL) / 3600)} hours. If you left, stop it where it asked and only that time logs.</p>
					<div class="focus-ask-acts">
						<button type="button" class="quiet" onclick={stopAtAsk}>Stop at {askedAt}</button>
						<button type="button" class="primary" onclick={stillHere}>Still here</button>
					</div>
				</div>
			{/if}
			<button type="button" class="primary focus-go" aria-keyshortcuts="Space" onclick={big}>{bigLabel}</button>
			<div class="focus-acts">
				{#each acts as a (a.label)}<button type="button" aria-keyshortcuts={a.keys} onclick={a.run}>{a.label}</button>{/each}
			</div>
			{#if tiles.length}
				<div class="focus-parts" role="group" aria-label="What you are on">
					{#each tiles as t, i (t.id)}
						<button type="button" class="focus-part {t.state}" aria-pressed={t.on} aria-label={t.say} aria-keyshortcuts={i < 9 ? String(i + 1) : undefined} onclick={() => pickPart(t.id)}
							><span class="focus-part-go" aria-hidden="true"
								>{#if t.run}<svg width="12" height="12" viewBox="0 0 16 16"><rect x="3.5" y="3" width="3" height="10" rx="1" fill="currentColor" /><rect x="9.5" y="3" width="3" height="10" rx="1" fill="currentColor" /></svg
									>{:else}<svg width="12" height="12" viewBox="0 0 16 16"><path d="M5 3v10l8-5z" fill="currentColor" /></svg>{/if}</span
							><span class="focus-part-words" aria-hidden="true"><b>{t.name}</b><span class="num">{t.time}</span></span></button
						>
					{/each}
				</div>
				{#if unsplit >= 1}<p class="focus-unsplit"><b class="num">{face(unsplit)}</b> not split{unsplitHint}</p>{/if}
			{/if}
			<FocusDay minutes={today} {goal} bind:editing={aiming} onsave={saveGoal} />
			{#if asking && !parts}
				<div class="focus-ask-split" role="group" aria-labelledby="focus-split-q">
					<p id="focus-split-q"><b>Let {asking.name} take several parts?</b></p>
					<p class="meta">Its options show here, each with a play of its own, and the minutes of each one are kept with the log. It changes the field for every habit with this Task; its page turns it off again.</p>
					<div class="focus-ask-acts">
						<button type="button" class="quiet" onclick={() => (asking = null)}>Not now</button>
						<button type="button" class="primary" onclick={letSplit}>Take several parts</button>
					</div>
				</div>
			{/if}
			{#if setting}
				<fieldset class="focus-lengths">
					<legend>Lengths, in minutes</legend>
					{#each [['focus', 'Focus'], ['break', 'Break'], ['long', 'Long break'], ['rounds', 'Rounds before a long break']] as [k, l] (k)}
						<label
							>{l}
							<input class="w-num num" type="number" inputmode="numeric" min="1" max={k === 'rounds' ? 12 : 180} value={lengths[k as keyof Lengths]} onchange={(e) => changeLength(k as keyof Lengths, e.currentTarget.value)} /></label
						>
					{/each}
					{#if clock?.own}<p class="meta focus-own">This one keeps its {clock.own} minutes; the next takes {phase === 'focus' ? lengths.focus : lengths[phase]}.</p>{/if}
					<button type="button" class="quiet" onclick={() => (setting = false)}>Done</button>
				</fieldset>
			{/if}
			<p class="meta focus-keys" aria-hidden="true">{keysSaid}</p>
		</div>

		{#if picking}
			<div class="focus-scrim" aria-hidden="true" onclick={closePicker}></div>
			<div class="focus-sheet" role="dialog" aria-modal="true" aria-label="What is this time for?">
				<p class="focus-ask">What is this time for?</p>
				{#if failed}
					<p class="meta">Today’s habits can’t be reached right now. <button type="button" class="link" onclick={openPicker}>Try again</button></p>
				{:else if !aims}
					<p class="meta">Looking at today…</p>
				{:else}
					{#each aims as a (a.occurrence)}
						<button type="button" class="focus-option" aria-pressed={aim?.occurrence === a.occurrence} onclick={() => choose(a)}
							><span class="focus-radio" aria-hidden="true"></span><span class="focus-option-words"><b><Said text={nameOf(a, shown)} /></b><span class="meta">{meta(a)}</span></span></button
						>
					{/each}
					{#if !aims.length}<p class="meta">None of today’s habits logs time yet. A habit with a time field (in minutes) shows here.</p>{/if}
				{/if}
				<div class="focus-sep" aria-hidden="true"></div>
				<button type="button" class="focus-option" aria-pressed={!aim} onclick={() => choose(null)}
					><span class="focus-radio" aria-hidden="true"></span><span class="focus-option-words"
						><b>Focus time</b><span class="meta">No habit · {spanSaid(focusToday + (aim ? 0 : minutesOf(live)))} today · not on Today</span></span
					></button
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
		/* What has focus scrolls clear of the band over its end. */
		scroll-padding-block-end: var(--tabbar-clear);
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
	.focus-top > :global(:not(.focus-pick)) {
		flex: none;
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
	.focus-own {
		grid-column: 1 / -1;
		margin: 0;
	}
	.focus-lengths > button {
		grid-column: 1 / -1;
		justify-self: end;
	}

	/* The parts: two columns on a phone, a centred row of tiles on a wide screen. */
	.focus-parts {
		display: grid;
		/* Two columns on a phone; one when the text is so large that a name wouldn't fit in two. */
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
		gap: var(--space-inline);
		align-self: stretch;
	}
	@media (min-width: 40rem) {
		.focus-parts {
			display: flex;
			flex-wrap: wrap;
			justify-content: center;
			align-self: center;
			max-inline-size: 56rem;
		}
		.focus-part {
			inline-size: 10.625rem;
		}
	}
	.focus-part {
		justify-content: flex-start;
		gap: var(--space-inline);
		min-block-size: var(--target-act);
		padding: var(--space-tight) var(--space-inline);
		text-align: start;
		background: var(--surface-sunken);
		border: 1px solid var(--line);
	}
	.focus-part:hover {
		border-color: var(--line-control);
	}
	.focus-part-go {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		inline-size: 1.75rem;
		block-size: 1.75rem;
		box-sizing: border-box;
		border: 1px solid var(--line-control);
		border-radius: 50%;
	}
	.focus-part-words {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
	}
	.focus-part-words > b {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.focus-part-words > span {
		color: var(--ink-muted);
		font-size: var(--font-size-meta);
	}
	/* On now: the accent play, an ink edge, lifted. Paused: the ink edge. Next (a break): dashed, in the break's green. */
	.focus-part.run {
		background: var(--surface-lifted);
		border-color: var(--line-chosen);
		box-shadow:
			var(--chosen-shadow),
			var(--shadow-tile);
	}
	.focus-part.run > .focus-part-go {
		color: var(--on-accent);
		background: var(--accent);
		border-color: var(--accent);
	}
	.focus-part.held {
		border-color: var(--line-chosen);
	}
	.focus-part.next {
		border-style: dashed;
		border-color: var(--good);
	}
	.focus-part.next > .focus-part-go {
		color: var(--good);
		border-color: var(--good);
	}
	.focus-part:is(.run, .held, .had) .focus-part-words > span {
		color: var(--ink);
	}
	.focus-unsplit {
		margin: 0;
		color: var(--ink-muted);
		font-size: var(--font-size-meta);
		text-align: center;
	}
	.focus-unsplit > b {
		color: var(--ink);
		font-weight: 600;
	}
	/* Where the clock runs, when that is another device: a line over the track, its button in the line. */
	.focus-away {
		margin: 0;
		color: var(--ink-muted);
		font-size: var(--font-size-meta);
		text-align: center;
	}
	/* The keys, only where there is a keyboard and a pointer that hovers. */
	.focus-keys {
		margin: 0;
		text-align: center;
	}
	@media (hover: none), (pointer: coarse) {
		.focus-keys {
			display: none;
		}
	}
	.focus-ask-split {
		display: flex;
		flex-direction: column;
		gap: var(--space-tight);
		max-inline-size: 28rem;
		margin: 0;
		padding: var(--space-group);
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
		background: var(--surface-raised);
	}
	.focus-ask-split > p {
		margin: 0;
	}
	.focus-ask-acts {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-inline);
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
		/* Its end clears the band, which lies over it on a phone. */
		padding: var(--space-group) var(--space-group) var(--tabbar-clear);
		scroll-padding-block-end: var(--tabbar-clear);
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
			scroll-padding-block-end: 0;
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
	/* Today's habits above, Focus time (no habit) under. */
	.focus-sep {
		flex: none;
		block-size: 1px;
		margin-block: var(--space-tight);
		background: var(--line);
	}
</style>
