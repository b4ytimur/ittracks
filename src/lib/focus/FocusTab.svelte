<script lang="ts">
	// The focus timer in the title line, after the page's title (TitleLine), and in the pin that stays at the top while it
	// runs and the line has scrolled away (FocusPin; both focus-tab.css). A quiet button: a timer mark while nothing runs;
	// the minutes left in a ring that fills as the round goes (grey while paused, green in a break) and the clock beside
	// it; Play and "Start round 2" once a break is over; on a wide screen the habit (and the part on now) after the clock.
	// It opens the full screen (FocusScreen). Until it has read the clock kept in this browser it draws the one the server
	// read (its cookie, or the one kept for every device), so a reload draws the same timer from the first paint. While the
	// clock runs on another device, the words say so: "On your phone".
	import { deviceWords, elapsed, faceWords, lengthOf, roundNo, stillThere, type Held, type Kind } from './clock';
	import { spoken } from '#lib/private/scramble.ts';
	import { aimWords, awayKind, focus, myKind, openFocus, type Seen } from './focus.svelte';

	type Face = { held: Held | null; away: Kind | null; now: number } | null;
	let {
		initial = null,
		shown = false,
		running = false
	}: {
		initial?: Face;
		shown?: Seen;
		/** Only while it runs, is paused or waits to start: a phone's title line, whose ⋯ opens it otherwise. */
		running?: boolean;
	} = $props();

	const clock = $derived(focus.read ? focus.clock : (initial?.held?.clock ?? null));
	const now = $derived(focus.read ? focus.now : (initial?.now ?? 0));
	// The habit, and the part on now: "Spanish · Anki".
	const name = $derived(aimWords(clock, shown));
	/** Where it runs, when that is another device: "your phone". Before this tab knows its own kind, as the server said. */
	const away = $derived.by(() => {
		const kind = focus.read ? awayKind() : (initial?.away ?? null);
		return kind && (focus.read ? deviceWords(kind, myKind()) : `your ${kind}`);
	});
	/** Counting up for three hours or more: it asks whether you are still there. */
	const asking = $derived(stillThere(clock, now));
	const on = $derived(!!clock && (clock.status === 'running' || clock.status === 'paused'));
	const ready = $derived(clock?.status === 'ready');
	const up = $derived(!!clock && clock.mode === 'up' && clock.phase === 'focus');
	const len = $derived(clock ? lengthOf(clock) : 0);
	const gone = $derived(clock && on ? elapsed(clock, now) : 0);
	const rest = $derived(!!clock && clock.phase !== 'focus');
	const paused = $derived(clock?.status === 'paused');
	/** The ring's share: full while counting up, else the part of the phase that has gone. */
	const share = $derived(up ? 1 : len ? Math.min(1, gone / len) : 0);
	const RING = 2 * Math.PI * 10.5;
	const number = $derived(up ? Math.floor(gone / 60) : Math.ceil((len - gone) / 60 - 1e-9));
	const words = $derived(`${asking ? 'Still there? ' : ''}${faceWords(clock, now)}`);
	const label = $derived.by(() => {
		if (!clock || clock.status === 'idle') return 'Focus timer';
		if (ready) return `Focus timer: break over, start round ${roundNo(clock)}, ${name}`;
		if (asking) return `Focus timer: still there? Counting up for ${Math.floor(gone / 3600)} hours, ${name}`;
		const what = up ? `${number} min so far` : `${number} min left ${rest ? `of the ${clock.phase === 'long' ? 'long break' : 'break'}` : `in round ${roundNo(clock)}`}`;
		return `Focus timer${away ? ` on ${away}` : ''}: ${paused ? 'paused, ' : ''}${what}, ${name}`;
	});
</script>

{#if on || ready || !running}<button type="button" class="focus-tab" class:ready class:rest class:paused aria-label={spoken(label)} title={on || ready ? undefined : label} aria-haspopup="dialog" aria-expanded={focus.open} onclick={openFocus}>
	{#if on}
		<span class="focus-ring" aria-hidden="true"
			><svg viewBox="0 0 24 24"
				><circle class="ring-line" cx="12" cy="12" r="10.5" /><circle class="ring-fill" cx="12" cy="12" r="10.5" stroke-dasharray="{(RING * share).toFixed(1)} {RING.toFixed(1)}" transform="rotate(-90 12 12)" /></svg
			><span class="ring-num">{asking ? '?' : number}</span></span
		>
		<span class="focus-words" aria-hidden="true">{words} <span>{away ? `On ${away}` : name}</span></span>
	{:else if ready}
		<svg class="focus-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7.5-4.5z" fill="currentColor" /></svg>
		<span class="focus-words" aria-hidden="true">Start round {clock ? roundNo(clock) : 1} <span>{name}</span></span>
	{:else}
		<svg class="focus-mark" viewBox="0 0 16 16" aria-hidden="true"
			><circle cx="8" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M8 6.5V9l1.75 1.25M6.5 2h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg
		>
	{/if}
</button>{/if}
