<script lang="ts">
	// A log that leads through itself, like a slide show: one step over the whole screen, a large Done, then its rest, and
	// when that is over the next one is there. It is a view of the log it stands over (Log), which holds every value and
	// logs what is done here, so it can be left and taken up again anywhere; what is its own is only where it stands and its
	// clocks. The rest is the app's one rest clock (rest.svelte.ts), so it goes on in the band once this is closed. A set
	// held for a time counts down and logs itself. While it is open the screen of a phone stays awake.
	// A modal dialog, as a sheet is: the page under it keeps still, Esc leaves, and focus goes back to what opened it.
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { keepAwake } from '#lib/awake.ts';
	import { chime, hearing } from '#lib/chime.ts';
	import { face } from '#lib/focus/clock.ts';
	import { myKind } from '#lib/focus/focus.svelte.ts';
	import Said from '#lib/private/Said.svelte';
	import { endRest, moreRest, rest, startRest } from '#lib/rest.svelte.ts';
	import { band } from '#lib/toast.svelte.ts';
	import Sheet from '#lib/ui/Sheet.svelte';
	import WayGroups from '#lib/ui/WayGroups.svelte';
	import type { Way } from '#lib/ui/Ways.svelte';
	import { barsOf, before, countOf, countText, goOn, LEAD, matesOf, nextOpen, numberOf, pauseBetween, rowText, sameStep, setsOf, skipped, skippedPlace, stepText, stillAt, straightOn, turnsText, wordOf, type GuidePlace, type GuideRow, type Step } from './guide';
	import { clockText } from './plan';
	import { quoted } from '#lib/row-note.ts';
	import NoteButton from './NoteButton.svelte';
	import PartButton from './PartButton.svelte';
	import RowNote from './RowNote.svelte';
	import SetMarks from './SetMarks.svelte';

	let {
		name,
		places,
		href,
		entry,
		extra,
		once,
		ways,
		settings,
		onstep,
		ondone,
		onundo,
		onrownote,
		onmore,
		onless,
		onfinish,
		onnote,
		onclose
	}: {
		/** The habit. */
		name: string;
		places: GuidePlace[];
		/** The log's address: its rest clock carries it, so one that runs already is taken up here. */
		href: string;
		/** A step's values, to change where they stand; nothing for one that is only ticked. The word keeps the ids of two drawings of it apart. */
		entry: Snippet<[Step, string]>;
		/** What else there is to say of a step's Task (how to do it). */
		extra: Snippet<[Step]>;
		/** What is filled in once for all the rows of a step's place. */
		once: Snippet<[Step, string]>;
		/** What the ⋯ offers for a step; in the rest before it also about the one just done. */
		ways: (s: Step, was: Step | null) => (Way | '-')[];
		/** The log's settings that matter here, under them. */
		settings?: Snippet;
		/** The step in front, whenever it is another; none at the end. */
		onstep: (s: Step | null) => void;
		/** Done: log it. `held`: the seconds a held set was stopped at. */
		ondone: (s: Step, held?: number) => void;
		/** Not done after all. */
		onundo: (s: Step) => void;
		/** A note written on a step. */
		onrownote: (s: Step, text: string) => void;
		/** Something is to follow a step straight on (a drop): it is there now, at the step this gives. */
		onmore: (s: Step) => Step | null;
		/** What was to follow, not done, is taken away. */
		onless: (s: Step) => void;
		onfinish: () => void;
		onnote?: () => void;
		onclose: () => void;
	} = $props();

	let screen = $state<HTMLDialogElement>();
	let now = $state(Date.now());

	// ----- Where it stands: at a step, resting before it, holding it, or at the end -----
	const place = (s: Step | null) => places.find((p) => p.key === s?.key);
	const slotted = (s: Step | null) => s && { ...s, slot: place(s)?.slot ?? '' };
	let at = $state.raw(untrack(() => slotted(goOn(places))));
	/** The step there now: the places can change under it (a swap, a level, a set removed). */
	const here = $derived(at && (stillAt(places, at) ?? goOn(places)));
	const on = $derived(place(here));
	const row = $derived(here ? on?.rows[here.row] : undefined);
	/** The step done last: the rest says it, to correct. */
	let from = $state.raw<Step | null>(null);
	/** The rest before the step in front, and how long it was to be, for its bar. */
	let resting = $state(untrack(() => !!rest.now && rest.now.href === href && rest.now.end > now));
	let full = $state(untrack(() => (rest.now ? Math.ceil((rest.now.end - now) / 1000) : 0)));
	/** When a held set begins to count; none while none is held. */
	let counting = $state<number | null>(null);
	/** Which way the next one slides in. */
	let back = $state(false);
	/** It was done when it came: looked at again. One that is ticked off part by part is done only by Done, which brings its rest. */
	let again = $state(false);
	/** Done was pressed with nothing filled in to log. */
	let bare = $state(false);

	const restLeft = $derived(resting && rest.now ? (rest.now.end - now) / 1000 : 0);
	const hold = $derived(row?.hold ?? 0);
	const holdLeft = $derived(counting === null ? 0 : now < counting ? (counting - now) / 1000 : hold - (now - counting) / 1000);
	/** The seconds held so far, as the clock shows them. */
	const held = $derived(counting === null || now < counting ? 0 : Math.max(1, hold - Math.max(0, Math.ceil(holdLeft))));
	const front = $derived(!here || !on || !row ? 'end' : restLeft > 0 ? 'rest' : counting !== null ? (now < counting ? 'lead' : 'hold') : 'set');
	const slide = $derived(front === 'end' ? 'end' : `${front === 'lead' ? 'hold' : front} ${here!.key} ${here!.row}`);
	const count = $derived(countOf(places));
	const all = $derived(!count.left);
	/** What Done brings after it, and the pause before that; the last one has nothing to rest for. */
	const then = $derived.by(() => {
		const next = here && nextOpen(places, here);
		if (!here || !next || sameStep(next, here)) return null;
		const straight = next.key === here.key && next.row === here.row + 1 ? place(next)?.rows[next.row]?.part : null;
		return { pause: pauseBetween(places, here, next), straight, turn: next.key !== here.key && matesOf(places, here.key).some((p) => p.key === next.key) ? place(next)!.name : '' };
	});
	const thenText = $derived(
		then?.pause ? `Then ${then.pause.name.toLowerCase()} ${clockText(then.pause.seconds)}` : then?.straight ? `Then straight on${then.straight.to ? ` with ${then.straight.to}` : ''}, no rest` : then?.turn ? `Then straight on: ${then.turn}` : ''
	);

	function go(s: Step | null, backwards = false) {
		at = slotted(s);
		back = backwards;
		again = !!(s && place(s)?.rows[s.row]?.done);
		bare = false;
		counting = null;
		since = Date.now();
	}
	/** Another step, now: no rest before it. */
	function jump(s: Step | null, backwards = false) {
		if (resting) endRest();
		resting = false;
		go(s, backwards);
	}

	// ----- One press does one thing: what comes under the thumb as a slide changes waits a moment for the next -----
	let since = untrack(() => now);
	const PRESS_MS = 400;
	const press = (then: () => void) => () => {
		if (Date.now() - since < PRESS_MS) return;
		// A box that holds text it can't read holds no number: it is fixed or cleared first.
		const bad = screen?.querySelector<HTMLElement>('.guide-body input[aria-invalid="true"]');
		if (bad) return bad.focus();
		hearing();
		then();
	};

	function done(seconds?: number) {
		if (!here || !on) return;
		const was = here;
		ondone(was, seconds);
		if (!place(was)?.rows[was.row]?.done) {
			bare = true;
			return;
		}
		goOnFrom(was);
	}
	/** What comes after a step that is done, once the pause between them is over. */
	function goOnFrom(was: Step) {
		const next = nextOpen(places, was);
		const pause = pauseBetween(places, was, next);
		from = was;
		if (pause && next) {
			startRest(pause.seconds, stepText(place(next)!, next.row), href, pause.name);
			full = pause.seconds;
			now = Date.now();
			resting = true;
		} else {
			endRest();
			resting = false;
		}
		go(next);
	}
	/** A drop asked for: it follows once this one is done; asked for after that, it is there now, its rest over. */
	function dropAfter(s: Step) {
		const done = place(s)?.rows[s.row]?.done;
		const added = onmore(s);
		if (done && added) jump(added);
	}
	/** The drop or the warm-up in front is left out: after a drop it goes on as if the one before it had just been done. */
	function without(s: Step) {
		const lead = place(s)?.rows[s.row]?.lead;
		const was = before(places, s);
		onless(s);
		// Without a warm-up, the set it led up to is there.
		if (lead) jump(s);
		else if (was) goOnFrom(was);
		else jump(nextOpen(places, null));
	}
	const startHold = () => {
		now = Date.now();
		counting = now + LEAD * 1000;
		since = now;
	};
	function longer() {
		moreRest(15);
		full += 15;
	}
	const buzz = () => {
		chime();
		navigator.vibrate?.(300);
	};

	const clocked = $derived(resting || counting !== null);
	$effect(() => {
		if (!clocked) return;
		const beat = () => {
			const before = now;
			now = Date.now();
			// Ended from elsewhere (another tab, the band), or over: the next one is there. Long over (the phone was locked), without a sound.
			if (resting && (!rest.now || now >= rest.now.end)) {
				if (rest.now && now - rest.now.end < 2000) buzz();
				endRest();
				resting = false;
				since = now;
			}
			if (counting === null) return;
			if (before < counting && now >= counting) buzz();
			if (now >= counting + hold * 1000) {
				if (now - counting - hold * 1000 < 2000) buzz();
				done();
			}
		};
		const t = setInterval(beat, 100);
		return () => clearInterval(t);
	});

	$effect(() => {
		const s = here;
		untrack(() => onstep(s));
	});

	// ----- What it says -----
	const line = $derived(on && row && here ? [rowText(on, here.row), (row.part ? !row.part.rest : straightOn(places, here)) ? 'straight on' : '', row.failed ? 'to failure' : '', row.last ? `last ${row.last}` : ''].filter(Boolean).join(' · ') : '');
	const holdText = $derived(hold < 60 ? `${hold} s` : face(hold));
	const word = $derived(wordOf(places));
	const endWord = $derived(all ? (word ? `All ${count.all} ${word} done` : 'All done') : `${count.left} left`);
	const said = $derived(
		front === 'end' || !on || !row || !here
			? endWord
			: front === 'rest'
				? `${on.rest?.name ?? 'Rest'}. Next: ${stepText(on, here.row)}${row.text ? `, ${row.text}` : ''}.`
				: front === 'lead'
					? 'Get into position.'
					: front === 'hold'
						? `Hold it for ${holdText}.`
						: `${on.name}${on.words ? `, ${rowText(on, here.row).toLowerCase()}` : ''}${row.text ? `, ${row.text}` : ''}${row.done ? ', done' : ''}.`
	);
	/** What the app said since this step came (a swap made, a save that failed): the band that shows it is under this. */
	const news = $derived.by(() => {
		void slide;
		const e = band.entries[0];
		return e && (e.at ?? 0) > untrack(() => since) ? e.text : '';
	});
	/** Each row of a place with what it holds, "–" for one not done. */
	const resultOf = (p: GuidePlace) =>
		setsOf(p).map((s) => s.map(({ row: r }) => `${r.part || r.lead ? `${(r.part ?? r.lead)!.mark}\u00a0` : ''}${r.done ? r.text.replaceAll(' ', '\u00a0') || '✓' : '–'}`).join(' ')).join(', ');
	const leftOf = (p: GuidePlace) => {
		const { all, done, left } = countOf([p]);
		return left ? `${done} of ${all}` : '✓';
	};
	/** What is written on a row, or, not done yet, what was last time. */
	const noteLine = (r: GuideRow) => (r.note?.text.trim() ? quoted(r.note.text.trim()) : !r.done && r.note?.last ? `Last time: ${quoted(r.note.last)}` : '');
	const firstOpen = (p: GuidePlace): Step => ({ key: p.key, row: Math.max(0, p.rows.findIndex((r) => !r.done)) });

	// ----- Its sheets: every step, the ⋯, what is filled in once, and one step's values -----
	let steps = $state<Sheet>();
	let more = $state<Sheet>();
	let onceSheet = $state<Sheet>();
	let fixSheet = $state<Sheet>();
	let noteSheet = $state<Sheet>();
	/** The step a note is written on: it stays that one when a rest ends meanwhile. */
	let noting = $state.raw<Step | null>(null);
	const notingAt = $derived(place(noting));
	const noteNow = $derived(noting ? notingAt?.rows[noting.row]?.note : null);
	let noteBox = $state<HTMLTextAreaElement | null>(null);
	async function write(s: Step) {
		noting = s;
		noteSheet?.show();
		await tick();
		noteBox?.focus();
	}
	/** The step the buttons on this slide are about: the one in front, or in a rest the one just done. */
	const about = $derived(front === 'set' ? here : front === 'rest' ? from : null);
	const aboutRow = $derived(about ? place(about)?.rows[about.row] : undefined);
	/** The step whose values are corrected. */
	let fix = $state.raw<Step | null>(null);
	const fixing = $derived(place(fix));
	const fixRow = $derived(fix ? fixing?.rows[fix.row] : undefined);
	function change(s: Step) {
		fix = s;
		fixSheet?.show();
	}
	function takeBack(s: Step) {
		fixSheet?.close();
		onundo(s);
		jump(s, true);
	}
	const items = $derived.by((): (Way | '-')[] => {
		if (!here || !on || front === 'end') return [];
		const s = here;
		const after = skippedPlace(places, s);
		return [...ways(s, front === 'rest' ? from : null), ...(on.rows.filter((r) => !r.done).length > 1 && after ? ['-' as const, { label: `Skip the rest of ${on.name}`, onselect: () => jump(after) }] : [])];
	});

	// ----- Open: over the page, focus on what goes on, the screen awake -----
	const main = () => screen?.querySelector<HTMLElement>('.guide-act');
	onMount(() => {
		screen?.showModal();
		hearing();
		main()?.focus();
		return () => screen?.close();
	});
	$effect(() => {
		void slide;
		void tick().then(() => {
			const has = document.activeElement;
			if (!has || has === document.body || has === screen) main()?.focus();
		});
	});
	const going = $derived(front !== 'end');
	$effect(() => {
		if (going && myKind() !== 'computer') return keepAwake();
	});
	const share = (left: number, of: number) => `${Math.min(100, Math.max(0, (left / Math.max(1, of)) * 100))}%`;
</script>

{#snippet chevron(d: string)}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>{/snippet}

<!-- What can be added to a step, under its numbers; in a rest it is about the one just done. -->
{#snippet extras()}
	{#if about && aboutRow && (aboutRow.more || aboutRow.note)}
		{@const said = stepText(place(about)!, about.row)}
		<div class="guide-extra">
			{#if aboutRow.more}<PartButton label={aboutRow.more.label} chosen={aboutRow.more.on} mark={aboutRow.more.mark} on={said} onclick={press(() => dropAfter(about))} />{/if}
			{#if aboutRow.note}<NoteButton written={!!aboutRow.note.text.trim()} on={said} aria-haspopup="dialog" onclick={() => write(about)} />{/if}
		</div>
	{/if}
{/snippet}

<dialog class="guide" bind:this={screen} aria-label="{name}, one at a time" tabindex="-1" onclose={(e) => e.target === screen && onclose()}>
	<p class="vh" role="status">{said}</p>
	<header class="guide-top">
		<button type="button" class="quiet" aria-label="Close, back to the whole log" onclick={() => screen?.close()}>Close</button>
		{#if front === 'end'}<p class="guide-where num">{countText(places)}</p>
		{:else}<button type="button" class="guide-where num" aria-haspopup="dialog" aria-label="{numberOf(places, here!)} of {count.all}, all of them" onclick={() => steps?.show()}>{numberOf(places, here!)} of {count.all} {@render chevron('M5 9l7 7 7-7')}</button>{/if}
		<button type="button" class="icon-button" class:guide-gone={front === 'end'} aria-haspopup="dialog" aria-label="More for {on?.name ?? name}" onclick={() => more?.show()}
			><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" aria-hidden="true"><path d="M5.5 12h.01M12 12h.01M18.5 12h.01" /></svg></button
		>
	</header>
	<div class="guide-marks" aria-hidden="true">
		{#each barsOf(places) as p (p.key)}
			<span style:flex-grow={p.bars.length}>{#each p.bars as s, n (n)}<i>{#each s as x (`${x.key} ${x.row}`)}<b class:done={x.done} class:now={front !== 'end' && sameStep(here, x)}></b>{/each}</i>{/each}</span>
		{/each}
	</div>

	{#key slide}
		<div class="guide-slide" class:back>
			<div class="guide-body">
				{#if front === 'end' || !on || !row || !here}
					<div class="guide-name">
						<h2>{endWord}</h2>
						<p>{all ? 'Tap one to correct it' : 'Go back for the ones you skipped, or finish like this'}</p>
					</div>
					<div class="card guide-list">
						{#each places as p (p.key)}
							{@const whole = p.rows.every((r) => r.done)}
							<button type="button" onclick={press(() => (whole ? change({ key: p.key, row: 0 }) : jump(firstOpen(p))))}><span class="guide-what"><b>{p.name}</b></span><bdi class="num guide-muted" dir="ltr">{resultOf(p)}</bdi></button>
						{/each}
					</div>
				{:else if front === 'rest'}
					<div class="guide-clock rest">
						<p>{rest.now?.name ?? 'Rest'}</p>
						<b class="num" class:long={face(restLeft).length > 5} role="timer">{face(restLeft)}</b>
						<div class="guide-drain"><i style:inline-size={share(restLeft, full)}></i></div>
					</div>
					<div class="card guide-list">
						{#each [{ kind: 'Just done', s: from }, { kind: 'Next', s: here }] as x (x.kind)}
							{@const p = place(x.s)}
							{#if p && x.s && p.rows[x.s.row]}
								<button type="button" aria-label="{x.kind}: {stepText(p, x.s.row)}{p.rows[x.s.row].text ? `, ${p.rows[x.s.row].text}` : ''}. Change" onclick={() => change(x.s!)}
									><span class="guide-what"><span class="meta">{x.kind}</span><b>{stepText(p, x.s.row)}</b><bdi class="num" dir="ltr">{p.rows[x.s.row].text}</bdi>{#if noteLine(p.rows[x.s.row])}<span class="meta lg-row-note">{noteLine(p.rows[x.s.row])}</span>{/if}</span><span class="guide-change">Change</span></button
								>
							{/if}
						{/each}
					</div>
					{@render extras()}
				{:else if front === 'set'}
					<div class="guide-name">
						<h2>{on.name}</h2>
						{#if line}<p class="num"><bdi dir="ltr">{line}</bdi></p>{/if}
						{#if turnsText(places, here.key, here)}<p>{turnsText(places, here.key, here)}</p>{/if}
						{#if row.note?.last}<p class="guide-said">Last time: {quoted(row.note.last)}</p>{/if}
					</div>
					<div class="guide-entry">{@render entry(here, 'guide')}</div>
					{@render extras()}
					{#if on.once}
						<div class="card guide-list">
							<button type="button" aria-haspopup="dialog" onclick={() => onceSheet?.show()}><span class="guide-what">{on.once.name}</span><span class="guide-muted">{on.once.text || 'Not filled in'}</span>{@render chevron('M9 5l7 7-7 7')}</button>
						</div>
					{/if}
					{@render extra(here)}
				{:else}
					<div class="guide-name">
						<h2>{on.name}</h2>
						<p>{front === 'lead' ? 'Get into position' : [rowText(on, here.row), 'hold it'].filter(Boolean).join(' · ')}</p>
					</div>
					<div class="guide-clock" class:waits={front === 'lead'}>
						<b class="num" class:long={hold >= 3600 && front === 'hold'} role="timer">{front === 'lead' || hold < 60 ? Math.ceil(holdLeft) : face(holdLeft)}</b>
						<div class="guide-drain"><i style:inline-size={share(holdLeft, front === 'lead' ? LEAD : hold)}></i></div>
					</div>
				{/if}
				{#if bare && front === 'set' && !row?.done}<p class="guide-news" role="alert">Nothing is filled in yet. Fill something in, or skip it.</p>{/if}
				{#if news}<p class="guide-news meta" role="status"><Said text={news} /></p>{/if}
			</div>

			<footer class="guide-foot">
				{#if front === 'end' || !on || !row || !here}
					<button type="button" class="guide-act" class:primary={all} onclick={press(onfinish)}><b>Finish</b>{#if !all}<span>With {count.done} of {count.all}</span>{/if}</button>
					<div class="guide-pair">
						<button type="button" onclick={press(() => jump(before(places, null), true))}>{@render chevron('M15 5l-7 7 7 7')}Back</button>
						{#if onnote}<button type="button" onclick={press(onnote)}>Write a note</button>{/if}
					</div>
				{:else if front === 'rest'}
					<div class="guide-two">
						<button type="button" onclick={press(longer)}>+15 s</button>
						<button type="button" class="guide-act" onclick={press(() => jump(here))}>Skip the rest</button>
					</div>
				{:else if front === 'lead'}
					<button type="button" class="guide-act" onclick={press(() => go(here))}><b>Not yet</b><span>Back to the set</span></button>
				{:else if front === 'hold'}
					<button type="button" class="guide-act primary" onclick={press(() => done(held))}><b>Stop</b><span class="num">Logs the {held < 60 ? `${held} s` : face(held)} so far</span></button>
				{:else}
					{#if row.done && again}
						<button type="button" class="guide-act" onclick={press(() => jump(nextOpen(places, here)))}><b>Go on</b><span>{on.words ? `${rowText(on, here.row)} is logged` : 'This one is logged'}</span></button>
					{:else if hold}
						<button type="button" class="guide-act primary" onclick={press(startHold)}><b>Start {holdText}</b><span>Counts down, then logs itself</span></button>
						<button type="button" onclick={press(() => done())}>Done, without the clock</button>
					{:else}
						<button type="button" class="guide-act primary" onclick={press(() => done())}><b>Done</b>{#if thenText}<span>{thenText}</span>{/if}</button>
					{/if}
					<div class="guide-pair">
						<button type="button" class:guide-gone={!before(places, here)} onclick={press(() => jump(before(places, here!), true))}>{@render chevron('M15 5l-7 7 7 7')}Back</button>
						{#if row.done && again}<button type="button" onclick={press(() => onundo(here!))}>Take it back</button>
						{:else if row.part || row.lead}<button type="button" onclick={press(() => without(here!))}>Skip this {(row.part ?? row.lead)!.one}{@render chevron('M9 5l7 7-7 7')}</button>
						{:else}<button type="button" onclick={press(() => jump(skipped(places, here!)))}>Skip this {on.words?.one ?? 'one'}{@render chevron('M9 5l7 7-7 7')}</button>{/if}
					</div>
				{/if}
			</footer>
		</div>
	{/key}

	<Sheet title={countText(places)} line="Tap one to do it now. The rest wait." bind:this={steps}>
		<div class="card guide-list">
			{#each places as p (p.key)}
				<button type="button" aria-current={p.key === here?.key ? 'step' : undefined} onclick={() => (steps?.close(), jump(firstOpen(p)))}><span class="guide-what">{#if p.key === here?.key}<b>{p.name}</b>{:else}{p.name}{/if}{#if turnsText(places, p.key)}<span class="meta">{turnsText(places, p.key)}</span>{/if}</span><span class="num guide-muted">{leftOf(p)}</span></button>
			{/each}
		</div>
	</Sheet>
	<Sheet title={on?.name ?? name} line={on && here ? rowText(on, here.row) : ''} bind:this={more}>
		<WayGroups {items} onpick={() => more?.close()} />
		{@render settings?.()}
	</Sheet>
	<Sheet title={on?.once?.name ?? ''} line={on?.words ? `${on.name}, once for all ${on.words.many}` : ''} bind:this={onceSheet}>
		{#if here && on?.once}{@render once(here, 'guide-once')}{/if}
		{#snippet foot()}<button type="button" class="sheet-act primary" onclick={() => onceSheet?.close()}>OK</button>{/snippet}
	</Sheet>
	<Sheet title={fixing?.name ?? ''} line={fix && fixing ? [rowText(fixing, fix.row), fixRow?.done ? 'done' : ''].filter(Boolean).join(' · ') : ''} bind:this={fixSheet}>
		{#if fix && fixing && fixRow}
			{#if fixing.words && fixing.rows.length > 1 && fixing.rows.every((r) => r.done)}<SetMarks rows={fixing.rows.map((r, k) => ({ done: r.done, mark: (r.part ?? r.lead)?.mark, name: rowText(fixing, k) }))} open={fix.row} words={fixing.words} onopen={(k) => (fix = { key: fix!.key, row: k })} />{/if}
			{#key `${fix.key} ${fix.row}`}{@render entry(fix, 'guide-fix')}{/key}
			{#if fixRow.done && fixRow.more}<div class="guide-extra"><PartButton label={fixRow.more.label} chosen={fixRow.more.on} mark={fixRow.more.mark} on={stepText(fixing, fix.row)} onclick={() => (fixSheet?.close(), dropAfter(fix!))} /></div>{/if}
			{#if fixRow.note}<label class="field"><span class="label">Note on this {fixing.words?.one ?? 'one'}</span><RowNote text={fixRow.note.text} label="Note on {stepText(fixing, fix.row)}" onwrite={(t) => onrownote(fix!, t)} /></label>{/if}
		{/if}
		{#snippet foot()}
			<button type="button" class="sheet-act primary" onclick={() => fixSheet?.close()}>OK</button>
			{#if fixRow?.done}<button type="button" class="sheet-act" onclick={() => takeBack(fix!)}>Take it back</button>{/if}
		{/snippet}
	</Sheet>
	<Sheet title="Note on this {notingAt?.words?.one ?? 'one'}" line={noting && notingAt ? stepText(notingAt, noting.row) : ''} bind:this={noteSheet}>
		{#if noting && notingAt && noteNow}<RowNote text={noteNow.text} label="Note on {stepText(notingAt, noting.row)}" onwrite={(t) => onrownote(noting!, t)} bind:box={noteBox} />{/if}
		{#snippet foot()}<button type="button" class="sheet-act primary" onclick={() => noteSheet?.close()}>OK</button>{/snippet}
	</Sheet>
</dialog>

<style>
	/* The whole window on the page's own ground, its dots too. */
	.guide {
		position: fixed;
		inset: 0;
		box-sizing: border-box;
		inline-size: 100vw;
		block-size: 100dvh;
		max-inline-size: none;
		max-block-size: none;
		margin: 0;
		padding: 0;
		border: 0;
		overflow: hidden;
		overscroll-behavior: contain;
		color: var(--ink);
		background-color: var(--surface-page);
		background-image: var(--ground-dots);
		background-size: var(--ground-pitch) var(--ground-pitch);
		outline: none;
	}
	.guide[open] {
		display: flex;
		flex-direction: column;
	}
	/* One column, as wide as a phone's or a little wider. */
	.guide-top,
	.guide-marks,
	.guide-slide {
		box-sizing: border-box;
		inline-size: 100%;
		max-inline-size: 32rem;
		margin-inline: auto;
	}
	.guide-top {
		flex: none;
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		justify-items: start;
		gap: var(--space-tight);
		padding: calc(3 * var(--pitch)) var(--space-inline) 0;
	}
	.guide-top > .quiet {
		min-block-size: var(--target-touch);
		padding-inline: var(--space-inline);
	}
	.guide-top > :last-child {
		justify-self: end;
	}
	.guide-where {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-tight);
		min-block-size: var(--target-touch);
		margin: 0;
		padding: 0;
		border: 0;
		background: none;
		font-weight: 600;
	}
	.guide svg {
		flex: none;
	}
	.guide-gone {
		visibility: hidden;
	}
	/* Every step a bar, those of one Task together. */
	.guide-marks {
		flex: none;
		display: flex;
		gap: calc(2 * var(--pitch));
		padding: var(--space-inline) var(--space-group);
	}
	.guide-marks > span {
		display: flex;
		flex: 1 1 0;
		gap: calc(var(--pitch) / 2);
		min-inline-size: 0;
	}
	.guide-marks i {
		display: flex;
		flex: 1 1 0;
		min-inline-size: 0;
		block-size: calc(1.5 * var(--pitch));
		border-radius: var(--radius-indicator);
		background: var(--line-inset);
		overflow: hidden;
	}
	/* A set with a drop is one bar, a part of it each. */
	.guide-marks b {
		flex: 1;
	}
	.guide-marks b.done {
		background: var(--good);
	}
	.guide-marks b.now {
		background: var(--ink);
	}

	.guide-slide {
		flex: 1;
		min-block-size: 0;
		display: flex;
		flex-direction: column;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	/* What it says scrolls over what goes on; with very large text both scroll, so neither is squeezed out. */
	.guide-body {
		flex: 1;
		min-block-size: 14rem;
		overflow-y: auto;
		overscroll-behavior: contain;
		display: flex;
		flex-direction: column;
		/* In the middle while it fits, from the top once it scrolls. */
		justify-content: safe center;
		gap: calc(7 * var(--pitch));
		padding: var(--space-group);
	}
	/* A short phone: closer together, so what goes under the numbers still stands over the button. */
	@media (max-height: 44rem) {
		.guide-body {
			gap: var(--space-group);
		}
	}
	.guide-name {
		text-align: center;
	}
	.guide-name > h2 {
		margin: 0;
		font-size: calc(2 * var(--font-size-body));
		line-height: calc(10 * var(--pitch));
		font-weight: 700;
		text-wrap: balance;
		overflow-wrap: anywhere;
	}
	.guide-name > p {
		margin: var(--space-tight) 0 0;
		color: var(--ink-muted);
	}
	.guide-body > :global(.howto) {
		flex: none;
		margin: 0;
	}
	.guide-news {
		text-wrap: balance;
		margin: 0;
		text-align: center;
	}

	/* The step's values, larger than anywhere: a number to a line between its − and +, its name under it. */
	.guide-entry:empty {
		display: none;
	}
	.guide-entry > :global(.lg-fields) {
		grid-template-columns: minmax(0, 1fr);
	}
	.guide-entry > :global(.lg-fields > .field:has(> .lg-num)) {
		display: flex;
		flex-direction: column;
	}
	.guide-entry > :global(.lg-fields > .field:has(> .lg-num) > .label) {
		order: 1;
		margin-block-start: 0;
		text-align: center;
	}
	.guide-entry > :global(.lg-fields .value-caption) {
		order: 2;
		text-align: center;
	}
	.guide-entry :global(.lg-num) {
		align-items: center;
	}
	.guide-entry :global(.lg-num > .lg-step) {
		inline-size: calc(16 * var(--pitch));
		min-block-size: calc(16 * var(--pitch));
	}
	.guide-entry :global(.lg-num > .lg-value) {
		border-color: transparent;
		background: none;
		font-size: min(calc(2 * var(--font-size-figure-lg)), 32cqi);
		line-height: calc(18 * var(--pitch));
		font-weight: 600;
		letter-spacing: -0.03em;
	}
	.guide-entry :global(.lg-num > .lg-value::placeholder) {
		font-size: inherit;
	}
	.guide-entry :global(.lg-num > .lg-value.lg-long) {
		font-size: min(calc(1.45 * var(--font-size-figure-lg)), 20cqi);
	}
	.guide-entry > :global(.lg-fields:has(> .field:nth-child(2)) .lg-value) {
		font-size: min(calc(1.45 * var(--font-size-figure-lg)), 24cqi);
		line-height: calc(14 * var(--pitch));
	}
	.guide-entry > :global(.lg-once) {
		padding: 0;
		border: 0;
	}
	/* A round's stations, one card, the ticked ones too. */
	.guide-entry > :global(.lg-stations) {
		margin-inline: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
		background: var(--surface-raised);
	}
	.guide-entry > :global(.lg-stations > li > .card) {
		border: 0;
		border-radius: 0;
		background: none;
		--elev: 0 0 transparent;
	}
	.guide-entry > :global(.lg-stations > li + li > .card) {
		border-block-start: 1px solid var(--line);
	}

	/* What can be added to a step, side by side under its numbers. */
	.guide-extra {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: var(--space-inline);
	}
	.guide-extra > :global(button) {
		min-block-size: calc(12 * var(--pitch));
		padding-inline: var(--space-inline);
	}
	.guide-name > .guide-said {
		overflow-wrap: anywhere;
		text-wrap: balance;
	}

	/* The clock of a rest or of a held set, and what is left of it as a bar that runs out. */
	.guide-clock {
		text-align: center;
	}
	.guide-clock > p {
		margin: 0;
		font-size: calc(1.25 * var(--font-size-body));
		line-height: calc(7 * var(--pitch));
		font-weight: 600;
	}
	.guide-clock > b {
		display: block;
		font-size: min(30vw, calc(3.33 * var(--font-size-figure-lg)));
		line-height: 1;
		font-weight: 600;
		letter-spacing: -0.04em;
	}
	/* 1:05:00 */
	.guide-clock > b.long {
		font-size: min(21vw, calc(2.33 * var(--font-size-figure-lg)));
	}
	.guide-clock.rest > b {
		color: var(--good);
	}
	.guide-clock.waits > b {
		color: var(--ink-muted);
	}
	.guide-drain {
		block-size: calc(1.5 * var(--pitch));
		margin-block-start: var(--space-group);
		border-radius: var(--radius-indicator);
		background: var(--line-inset);
		overflow: hidden;
	}
	.guide-drain > i {
		display: block;
		block-size: 100%;
		border-radius: var(--radius-indicator);
		background: var(--ink);
	}
	.guide-clock.rest .guide-drain > i {
		background: var(--good);
	}

	/* What was done and what comes, every Task with what it holds: a card of rows, each a press. */
	.card.guide-list {
		padding: 0;
	}
	.guide-list > button {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: calc(3 * var(--pitch));
		inline-size: 100%;
		min-block-size: calc(14 * var(--pitch));
		padding: var(--space-inline) var(--space-group);
		border: 0;
		border-radius: var(--radius-card);
		background: none;
		text-align: start;
	}
	.guide-list > button + button {
		border-block-start: 1px solid var(--line);
		border-start-start-radius: 0;
		border-start-end-radius: 0;
	}
	.guide-what {
		flex: 1;
		min-inline-size: 0;
		display: grid;
		overflow-wrap: anywhere;
	}
	.guide-what > b {
		font-weight: 600;
	}
	.guide-what > .meta,
	.guide-muted {
		color: var(--ink-muted);
	}
	.guide-muted {
		max-inline-size: 60%;
		text-align: end;
		overflow-wrap: anywhere;
	}
	.guide-change {
		color: var(--accent-ink);
		font-weight: 600;
	}

	/* What goes on, under the thumb, always in one place. */
	.guide-foot {
		flex: none;
		display: grid;
		gap: var(--space-inline);
		padding: var(--space-inline) var(--space-group) calc(var(--space-group) + env(safe-area-inset-bottom));
	}
	.guide-foot > button,
	.guide-two > button {
		min-block-size: var(--target-act);
		touch-action: manipulation;
	}
	.guide-foot > .guide-act {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 0;
		min-block-size: calc(18 * var(--pitch));
		border-radius: var(--radius-card);
	}
	.guide-act > b {
		font-size: calc(1.25 * var(--font-size-body));
		line-height: calc(6.5 * var(--pitch));
		font-weight: 700;
	}
	.guide-act > span {
		font-size: var(--font-size-label);
		line-height: calc(5 * var(--pitch));
	}
	.guide-two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-inline);
	}
	.guide-pair {
		display: flex;
		justify-content: space-between;
		gap: var(--space-inline);
	}
	.guide-pair > button {
		min-block-size: calc(12 * var(--pitch));
		padding-inline: var(--space-inline);
		border-color: transparent;
		background: none;
		color: var(--ink-muted);
	}

	/* Its sheets on a wide screen: as wide as its column. */
	@media (min-width: 40rem) {
		.guide > :global(.sheet) {
			inline-size: 32rem;
			margin-inline: auto;
			border-width: 1px 1px 0;
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.guide-slide {
			animation: guide-in var(--duration-settle) var(--ease-settle);
		}
		.guide-slide.back {
			--from: calc(-8 * var(--pitch));
		}
	}
	@keyframes guide-in {
		from {
			transform: translateX(var(--from, calc(8 * var(--pitch))));
		}
	}
</style>
