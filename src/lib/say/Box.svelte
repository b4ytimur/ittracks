<script lang="ts">
	// "What do you want to track?": said in the box, read back as a sentence whose words can be pressed. While it is
	// empty, a line says what it reads (one of SAY_LINES, turning between visits); once something is said, the line is
	// what it understood: its name (pressed to fix it), what kind it is, how much, how often, when, and its Area.
	// A tracker shows how often and when too, as they are saved with it; it has no amount.
	import { untrack } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { pick } from '#lib/examples.ts';
	import { SAY_LINES } from '#lib/hints/start.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { ex, exFill, turnNow } from '#lib/turn.svelte.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import { units } from '#lib/units-here.ts';
	import { amountWords, daysWords, kindOf, KIND_WORDS, limitWords, partWords, readHabit, type Days, type Kind, type Said } from './read';

	let {
		question = 'What do you want to track?',
		hint = '',
		text = $bindable(''),
		areas = [],
		quiet = false,
		onstarted
	}: {
		question?: string;
		/** The line under the box while it is empty; left out, it says what the box reads. */
		hint?: string;
		/** What is written, to start it from something (a search that found nothing). */
		text?: string;
		/** Your Areas, for the Area word. */
		areas?: { id: string; name: string }[];
		/** No hint under the read-back: a tour on the page teaches it. */
		quiet?: boolean;
		onstarted?: (habit: string) => void;
	} = $props();

	/** What the server started (src/lib/server/start.ts), for the band and its Undo. */
	type Started = { habit: string; task: string | null; name: string; part: { name: string; start: string; end: string } | null; undo: string };

	const id = $props.id();
	/** Words changed by hand, until something else is said. */
	let own = $state<Partial<Said> & { areaId?: string | null }>({});
	let busy = $state(false);
	let problem = $state('');
	const read = $derived(text.trim() ? { ...readHabit(text, units()), areaId: null, ...own } : null);
	const kind = $derived(read ? kindOf(read) : 'do');
	const rest = untrack(() => hint || exFill(pick(SAY_LINES, turnNow(), 'say-lines')));

	const DAYS: Days[] = [
		{ kind: 'every', every: 1 },
		{ kind: 'days', days: [0, 1, 2, 3, 4] },
		{ kind: 'days', days: [5, 6] },
		{ kind: 'every', every: 2 },
		...[1, 2, 3, 4, 5].map((times): Days => ({ kind: 'times', times, period: 'week' })),
		{ kind: 'times', times: 1, period: 'month' }
	];
	const PARTS: Pick<Said, 'part' | 'time'>[] = [
		{ part: null, time: null },
		{ part: 'Morning', time: null },
		{ part: 'Afternoon', time: null },
		{ part: 'Evening', time: null },
		{ part: 'Night', time: null }
	];
	const KINDS = Object.keys(KIND_WORDS) as Kind[];
	const words = <T,>(list: T[], now: T, say: (x: T) => string) => (list.some((x) => say(x) === say(now)) ? list : [now, ...list]);
	const days = $derived(read ? words(DAYS, read.days, daysWords) : []);
	const parts = $derived(read ? words(PARTS, { part: read.part, time: read.time }, partWords) : []);
	const said = $derived(read ? readHabit(text, units()) : null);
	const amounts = $derived(said && said.amount !== null ? [{ amount: said.amount, unit: said.unit }, { amount: null, unit: null }] : []);
	const areaWord = (a: string | null | undefined) => (a ? `in ${areas.find((x) => x.id === a)?.name ?? 'an Area'}` : 'no Area');

	/** Another kind. A tracker keeps no amount, so its amount goes from the line too; the amount word brings it back. */
	const changeKind = (k: Kind) => change({ stop: k === 'stop', track: k === 'track', ...(k === 'track' ? { amount: null } : {}) });

	/** A word was changed by hand: the hint about the words has done its job. */
	function change(next: Partial<Said> & { areaId?: string | null }) {
		own = { ...own, ...next };
		retireHint('start-say-words');
	}

	/** Where it shows on Today, for the band. */
	const where = (k: Kind) => (k === 'stop' ? 'is on Today, under Breaking' : k === 'track' ? 'is on Today, under Tracking' : 'is on Today');

	async function start(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		// Pressed before anything was written: it says so where it is heard, and the box takes focus.
		if (!read) return void ((problem = 'Write what you want to track first.'), document.getElementById(`${id}-t`)?.focus());
		busy = true;
		problem = '';
		const r = await runAction<{ started: Started }>('/?/start', { said: JSON.stringify(read) });
		busy = false;
		if (!r.ok || !r.data) return void (problem = r.error ?? 'Not started: the app couldn’t be reached. What you wrote is still here, so press Start tracking again.');
		const { habit, name, part, undo } = r.data.started;
		const k = kind;
		text = '';
		own = {};
		retireHint('start-say-words');
		retireHint('start-tour');
		showToast(
			`${name} ${where(k)}.${part ? ` ${part.name} (${part.start}–${part.end}) is a new part of the day, in Settings.` : ''}`,
			undoWith('/?/unstart', { undo }),
			undefined,
			{ label: 'Open it', run: () => goto(`/habits/${habit}`) }
		);
		await refreshAll();
		onstarted?.(habit);
	}
</script>

<form class="ob-box" onsubmit={start}>
	<div class="field">
		<label class="label" for="{id}-t">{question}</label>
		<input id="{id}-t" bind:value={text} maxlength="200" autocomplete="off" placeholder={ex('say')} aria-describedby={read || rest ? `${id}-h` : undefined} oninput={() => ((own = {}), (problem = ''))} />
	</div>
	{#if read}
		<p class="ob-said" id="{id}-h">
			<strong><InlineText value={read.name} editing label="Name" onsave={(v) => change({ name: v })} /></strong>
			<span aria-hidden="true">·</span>
			<label class="word"
				><span class="vh">What kind</span><span class="shown" aria-hidden="true">{KIND_WORDS[kind]}</span><select
					value={kind}
					onchange={(e) => changeKind(e.currentTarget.value as Kind)}
					>{#each KINDS as k (k)}<option value={k}>{KIND_WORDS[k]}</option>{/each}</select
				></label
			>
			{#if kind === 'stop'}{#if read.limit}<span aria-hidden="true">·</span><span>{limitWords(read.limit)}.</span>{/if}<span>A slip is logged when it happens.</span>
			{:else}
				{#if kind === 'track'}
					{#if read.unit}<span>in {read.unit}</span>{/if}
				{:else if amounts.length}
					<span aria-hidden="true">·</span>
					<label class="word"><span class="vh">How much</span><span class="shown" aria-hidden="true">{amountWords(read)}</span><select value={amountWords(read)} onchange={(e) => change({ ...amounts.find((a) => amountWords(a) === e.currentTarget.value) })}>{#each amounts as a (amountWords(a))}<option value={amountWords(a)}>{amountWords(a)}</option>{/each}</select></label>
				{/if}
				<span aria-hidden="true">·</span>
				<label class="word"><span class="vh">How often</span><span class="shown" aria-hidden="true">{daysWords(read.days)}</span><select value={daysWords(read.days)} onchange={(e) => change({ days: days.find((d) => daysWords(d) === e.currentTarget.value) })}>{#each days as d (daysWords(d))}<option value={daysWords(d)}>{daysWords(d)}</option>{/each}</select></label>
				<span aria-hidden="true">·</span>
				<label class="word"><span class="vh">When</span><span class="shown" aria-hidden="true">{partWords(read)}</span><select value={partWords(read)} onchange={(e) => change({ ...parts.find((p) => partWords(p) === e.currentTarget.value) })}>{#each parts as p (partWords(p))}<option value={partWords(p)}>{partWords(p)}</option>{/each}</select></label>
				{#if kind === 'track'}<span aria-hidden="true">·</span><span>logged any day, never missed</span>{/if}
			{/if}
			{#if areas.length}
				<span aria-hidden="true">·</span>
				<label class="word"
					><span class="vh">Area</span><span class="shown" aria-hidden="true">{areaWord(read.areaId)}</span><select value={read.areaId ?? ''} onchange={(e) => change({ areaId: e.currentTarget.value || null })}
						><option value="">no Area</option>{#each areas as a (a.id)}<option value={a.id}>in {a.name}</option>{/each}</select
					></label
				>
			{/if}
		</p>
		{#if !quiet}<Hint id="start-say-words" />{/if}
	{:else if rest}<p class="field-hint meta" id="{id}-h">{rest}</p>{/if}
	{#if problem}<p class="error meta" role="alert">{problem}</p>{/if}
	<div><button class:primary={!!read} aria-disabled={busy || !read}>{busy ? 'Starting…' : 'Start tracking'}</button></div>
</form>

<style>
	p {
		margin: 0;
	}
	.ob-box {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-inline);
	}
	.ob-said {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-tight);
		overflow-wrap: anywhere;
	}
	.word {
		position: relative;
		display: inline-flex;
		align-items: center;
		min-height: var(--target-min);
		margin: 0;
		color: inherit;
		font-size: inherit;
	}
	.shown {
		border-bottom: 1px dashed var(--line-control);
	}
	.word select {
		position: absolute;
		inset: 0;
		width: 100%;
		min-height: 0;
		margin: 0;
		padding: 0;
		opacity: 0;
		cursor: pointer;
	}
	.word:has(select:focus-visible) {
		outline: var(--focus-width) solid var(--focus-ring);
		outline-offset: var(--focus-width);
		border-radius: var(--radius-mark);
	}
	@media (hover: hover) {
		.word:hover .shown {
			border-bottom-color: var(--ink);
		}
	}
</style>
