<script lang="ts" module>
	type Focusable = { isConnected: boolean; focus?: () => void };
	/** Once an entry's button went with it: when focus fell to the page, back where the change was made, else to the
	 * band itself (keepFocus's fallback), for a place that is gone or takes no focus. Focus anywhere else stays. */
	export function refocus(doc: { activeElement: unknown; body: unknown }, ...to: (Focusable | null | undefined)[]) {
		for (const el of to) {
			if (doc.activeElement && doc.activeElement !== doc.body) return;
			if (el?.isConnected) el.focus?.();
		}
	}

	/** echo-shelf.css's tuck rule, word for word: the band is tucked only where this matches (not under Select, with
	 * the history open or with keyboard focus in the dock). */
	export const TUCKED = ".dock:not(:has(:focus-visible)) > .band.tucked:not([data-mode='select'], :has(> .history:not([hidden])))";

	/** The floor a menu never runs under (R2.6), where the dock comes to rest: the band pill's top while it shows, the
	 * top of its tab while it is hidden, else the tab pill's (the flush bar's), or the dock's bottom on a link-only
	 * page, else the screen's. Read from layout, not from what is drawn, so a slide still running counts as done. */
	export function dockFloor(): number {
		const dock = document.querySelector<HTMLElement>('.dock');
		if (!dock) return window.innerHeight;
		// Only while the band is folded: as it unfolds, the tab is still fading out over a band that shows.
		const peek = dock.querySelector<HTMLElement>(':scope > .band.folded ~ .band-peek');
		if (peek) return peek.getBoundingClientRect().top;
		const band = dock.querySelector<HTMLElement>(':scope > .band');
		const bar = dock.querySelector<HTMLElement>(':scope > .tabbar');
		const box = dock.getBoundingClientRect();
		if (band?.offsetHeight && !band.matches(TUCKED)) return box.top + band.offsetTop;
		// The tab pill steps aside under the focus timer's full screen (echo-shelf.css): then the dock's own foot.
		return bar?.offsetHeight ? bar.getBoundingClientRect().top : box.bottom;
	}

	/** Tells open menus that the floor moved: the band tucked or came back, or the dock resized. */
	export function sendFloor() {
		window.dispatchEvent(new CustomEvent('echo:floor', { detail: { floor: dockFloor() } }));
	}
</script>

<script lang="ts">
	// The band above the tab bar: the newest change with its Undo, how many more there are, and the
	// connection. Nothing in it goes away on a timer; it tucks under the bar while you scroll down. Hide folds it behind
	// the bar until the next change, leaving a tab over the bar's middle that brings it back.
	import { tick } from 'svelte';
	import { fade } from 'svelte/transition';
	import { refreshAll } from '$app/navigation';
	import { canUndo, type Whole } from '#lib/echo.ts';
	import Said from '#lib/private/Said.svelte';
	import { spoken } from '#lib/private/scramble.ts';
	import { endRest, forgotten, moreRest, rest, restText } from '#lib/rest.svelte.ts';
	import { band, bandHidden, dismiss, hideBand, showBand, showError, type Posted as Entry } from '#lib/toast.svelte.ts';

	type Face = { text: string; also: string | null; undo: boolean; count: number; hidden: boolean };
	let {
		status = '',
		face = null
	}: {
		status?: string;
		/** The band a reload brings back, as the server read it from the cookie (echo.ts readFace), or none. */
		face?: Face | null;
	} = $props();

	// Until this tab has read the band it keeps (keepBand, right after the page starts), it draws the face the server
	// drew: the same line, buttons and count, so the band is there from the first paint and nothing changes as the
	// real lines take over.
	const notYet = () => false;
	const faceLines = (f: Face): Entry[] => [
		{ id: -1, text: f.text, ...(f.undo ? { undo: notYet } : {}), ...(f.also ? { also: { label: f.also, run: notYet } } : {}) },
		...Array.from({ length: f.count - 1 }, (_, i) => ({ id: -2 - i, text: '', undo: notYet }))
	];
	const entries = $derived(band.kept || !face ? band.entries : faceLines(face));
	const first = $derived(entries[0]);
	let open = $state(false);
	/** The entry whose line is unfolded to everything it did: its id. */
	let whole = $state<number | null>(null);
	const unfolded = $derived(whole !== null && whole === first?.id && first.whole ? first.whole : null);
	let tucked = $state(false);
	let said = $state('');
	let shelf = $state<HTMLElement>();
	let peek = $state<HTMLElement>();
	/** Hidden: folded behind the tab bar (echo-shelf.css .folded). Select and a rest clock always show the band. */
	const folded = $derived((band.kept || !face ? bandHidden() : face.hidden) && !band.select && !rest.now);
	/**
	 * Where focus lands when the place a change was made is gone (a rename's box, a row that moved): the band while it
	 * shows something, its tab while it is hidden, else the page's heading, never the empty band under the tab bar
	 * where focus can't be seen.
	 */
	const landing = (): HTMLElement | null => {
		if (folded && peek) return peek;
		if (shelf && (entries.length || rest.now)) {
			tucked = false;
			return shelf;
		}
		const h = document.querySelector<HTMLElement>('main h1');
		if (h && !h.hasAttribute('tabindex')) h.tabIndex = -1;
		return h;
	};
	const back = (e: Entry) => tick().then(() => refocus(document, e.from as HTMLElement | null, e.from?.isConnected ? null : landing()));

	$effect(() => {
		if (first) {
			said = first.text;
			tucked = false;
		}
		if (entries.length < 2) open = false;
		if (whole !== null && !entries.some((e) => e.id === whole)) whole = null;
	});
	$effect(() => {
		if (band.note) said = band.note.text;
	});
	// Being offline or having changes waiting is news too: when that starts, a hidden band shows.
	let hadStatus = false;
	$effect(() => {
		if (status && !hadStatus) showBand();
		hadStatus = !!status;
	});

	// Hide: the list closes, the band folds, and focus goes to the tab that brings it back.
	async function hide() {
		open = false;
		hideBand();
		await tick();
		peek?.focus();
	}
	// The tab: the band grows back out of it to its own line (its history stays shut: the count opens it), and focus
	// goes to the band, which reads the newest line. Not tucked, even if the page moved a moment ago.
	async function unfold() {
		tucked = false;
		showBand();
		await tick();
		shelf?.focus();
	}
	// The tab fades as the band grows from under it, gone by the time the band is full width: half of duration-quick,
	// at once under reduced motion.
	const fading = () =>
		matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--duration-quick')) || 0) / 2;

	// The rest clock. It ticks only while there is one, and is silent: it buzzes once when it ends.
	let at = $state(Date.now());
	$effect(() => {
		const r = rest.now;
		if (!r) return;
		at = Date.now();
		let buzzed = at >= r.end;
		const t = setInterval(() => {
			at = Date.now();
			if (!buzzed && at >= r.end) {
				buzzed = true;
				navigator.vibrate?.(300);
			}
			if (forgotten(r, at)) endRest();
		}, 250);
		return () => clearInterval(t);
	});

	// Each time .tucked comes or goes (scroll down or up, at rest, a new line, a rest clock starting or ending), open
	// menus re-place on the new floor.
	$effect(() => {
		void (tucked && !rest.now);
		void folded;
		sendFloor();
	});

	let y = 0;
	let resting: ReturnType<typeof setTimeout>;
	function scroll() {
		const now = window.scrollY;
		// Back once the page rests, so an Undo is never further away than that.
		clearTimeout(resting);
		resting = setTimeout(() => (tucked = false), 900);
		if (Math.abs(now - y) < 8) return;
		tucked = now > y && now > 24 && now + window.innerHeight < document.documentElement.scrollHeight - 8;
		y = now;
	}

	// The pressed button goes with its entry, so each ends by putting focus back (back) rather than on the page.
	async function act(e: Entry) {
		dismiss(e.id);
		try {
			if (e.error) return void (await e.retry?.());
			const r = await Promise.resolve()
				.then(() => e.undo?.())
				.catch(() => false);
			if (r === false || typeof r === 'string') return void showError(typeof r === 'string' ? r : `Not undone: ${e.text}`, () => act(e));
			said = `Undone: ${e.text}`;
			await refreshAll();
		} finally {
			await back(e);
		}
	}
	/** The entry's other way: it says what it did itself. */
	async function also(e: Entry) {
		dismiss(e.id);
		try {
			const r = await Promise.resolve()
				.then(() => e.also?.run())
				.catch(() => false);
			if (r === false || typeof r === 'string') return void showError(typeof r === 'string' ? r : `Not done: ${e.also?.label}`, () => also(e));
			await refreshAll();
		} finally {
			await back(e);
		}
	}
</script>

<svelte:window onscroll={scroll} onkeydown={(e) => e.key === 'Escape' && ((open = false), (whole = null))} />

<!-- What it says; where one thing somebody said did several, a press unfolds each of them. -->
{#snippet line(e: Entry, more = '')}
	{#if e.whole}
		<button type="button" class="echo-text echo-whole" aria-expanded={whole === e.id} aria-controls="band-whole-{e.id}" onclick={() => ((whole = whole === e.id ? null : e.id), e.id === first?.id && (open = false))}
			><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg><span><Said text={[e.text, more].filter(Boolean).join(' · ')} /></span></button
		>
	{:else}<span class="echo-text"><Said text={[e.text, more].filter(Boolean).join(' · ')} /></span>{/if}
{/snippet}
{#snippet everything(w: Whole)}
	{#if w.said}<li class="heard">“{w.said}”</li>{/if}
	{#each w.parts as p, i (i)}<li>{p}</li>{/each}
{/snippet}
{#snippet acts(e: Entry)}
	{#if e.also && !e.error}<button type="button" class="small echo-act" aria-label="{e.also.label}: {spoken(e.text)}" onclick={() => also(e)}>{e.also.label}</button>{/if}
	{#if e.error && e.retry}<button type="button" class="small echo-act" aria-label="Retry: {spoken(e.text)}" onclick={() => act(e)}>Retry</button>
	{:else if canUndo(e)}<button type="button" class="small echo-act" aria-label="Undo: {spoken(e.text)}" onclick={() => act(e)}>Undo</button>{/if}
{/snippet}

<div class="band focus-inset" tabindex="-1" bind:this={shelf} class:tucked={tucked && !rest.now && !folded} class:folded class:clocked={rest.now && !band.select} data-mode={band.select ? 'select' : 'use'}>
	<p class="vh" role="status">{spoken(said)}</p>
	{#if rest.now && !band.select}
		<div class="clock" role="group" aria-label={rest.now.name ?? 'Rest'}>
			<a class="echo-text" href={rest.now.href}><span class="num" role="timer">{restText(rest.now.end, at, rest.now.name)}</span>{rest.now.label ? ` · ${rest.now.label}` : ''}</a>
			<span class="echo-acts">
				<button type="button" class="small echo-act" aria-label="15 s more: {rest.now.name ?? 'Rest'}" onclick={() => moreRest(15)}>+15 s</button>
				<button type="button" class="small echo-act" aria-label="Skip: {rest.now.name ?? 'Rest'}" onclick={endRest}>Skip</button>
			</span>
		</div>
	{/if}
	{#if band.select}
		<!-- Select keeps the newest change's Undo above its bar; a bulk change's is the bar's own "Undo the last change". -->
		{#if first && !first.error && canUndo(first) && !first.subject?.startsWith('bulk:')}
			<div class="echo focus-inset">
				<span class="echo-text"><Said text={first.text} /></span>
				{#key first.id}<span class="echo-acts">{@render acts(first)}</span>{/key}
			</div>
		{/if}
		{@render band.select()}
	{:else if first || status}
		<div class="echo focus-inset" inert={folded}>
			{#if first}{@render line(first, status)}{:else}<span class="echo-text"><Said text={status} /></span>{/if}
			{#if first}
				<!-- A new line has new buttons: a pressed Undo goes with its entry, so a second press can't undo the one under it. -->
				{#key first.id}
				<span class="echo-acts">
					{@render acts(first)}
					{#if entries.length > 1}
						<button type="button" class="small quiet echo-more" aria-expanded={open} aria-controls="band-history" aria-label="{entries.length - 1} earlier changes" onclick={() => ((open = !open), (whole = null))}
							>{entries.length - 1} more</button
						>
					{/if}
					<button type="button" class="small quiet echo-hide" aria-label="Hide the changes" onclick={hide}>Hide</button>
				</span>
				{/key}
			{/if}
		</div>
	{/if}
	<ol class="history" id="band-history" hidden={!open}>
		{#each entries.slice(1) as e (e.id)}
			<li>
				{@render line(e)}<span class="echo-acts">{@render acts(e)}</span>
				{#if e.whole && whole === e.id}<ul class="whole" id="band-whole-{e.id}">{@render everything(e.whole)}</ul>{/if}
			</li>
		{/each}
	</ol>
	{#if unfolded}<ul class="history whole" id="band-whole-{first.id}">{@render everything(unfolded)}</ul>{/if}
</div>
{#if folded}
	{@const n = entries.length}
	<!-- The tab over the bar's middle while the band is hidden: behind the tab pill, so only its top shows. -->
	<button type="button" class="band-peek focus-inset" bind:this={peek} out:fade={{ duration: fading() }} aria-label="Show {n} {n === 1 ? 'change' : 'changes'}" onclick={unfold}
		><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
			><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg
		><span class="num">{n}</span></button
	>
{/if}

<style>
	.clocked {
		flex-wrap: wrap;
		row-gap: var(--space-inline);
	}
	.clock,
	.clocked > :global(.echo) {
		flex: 1 0 100%;
	}
	.clock {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		min-height: calc(var(--band-height) - 2 * var(--space-tight)); /* the pill pads it, as it does the line */
	}
	.clock a {
		flex: 1 1 8em;
		min-width: 0;
		color: inherit;
		text-decoration: none;
		overflow-wrap: break-word;
	}
	@media (pointer: coarse) {
		.clock {
			min-height: calc(var(--target-touch) - 2 * var(--space-tight));
		}
	}
</style>
