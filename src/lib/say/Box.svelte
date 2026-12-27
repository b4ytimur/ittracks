<script lang="ts">
	// "What do you want to track?": said in the box, read back as a sentence whose words can be pressed. While it is
	// empty, a line says what it reads (one of SAY_LINES, turning between visits); once something is said, the line is
	// what it understood: its name (pressed to fix it), what kind it is, how much, how often, when, and its Area.
	// A tracker shows how often and when too, as they are saved with it; it has no amount. On a phone what it understood is
	// a card of rows, each opening its choices in a sheet (choices.ts has them for both).
	import { untrack } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { pick } from '#lib/examples.ts';
	import { SAY_LINES } from '#lib/hints/start.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { ex, exFill, turnNow } from '#lib/turn.svelte.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import { units } from '#lib/units-here.ts';
	import { readPhone } from '#lib/wide.ts';
	import { saidParts, type SaidHere, type SaidPart } from './choices';
	import { kindOf, limitWords, readHabit, type Kind } from './read';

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
	const phone = readPhone();
	/** Words changed by hand, until something else is said. */
	let own = $state<Partial<SaidHere>>({});
	let busy = $state(false);
	let problem = $state('');
	let naming = $state<Sheet>();
	let draft = $state('');
	const said = $derived(text.trim() ? readHabit(text, units()) : null);
	const read = $derived<SaidHere | null>(said && { ...said, areaId: null, ...own });
	const kind = $derived(read ? kindOf(read) : 'do');
	const parts = $derived(read && said ? saidParts(read, said, areas) : []);
	/** On a phone, under the rows: what its kind means for a day. */
	const kindSays = $derived(!read || kind === 'do' ? '' : kind === 'track' ? `Logged ${read.unit ? `in ${read.unit}, ` : ''}any day, never missed. ` : `${read.limit ? `${limitWords(read.limit).replace(/^a/, 'A')}. ` : ''}A slip is logged when it happens. `);
	const rest = untrack(() => hint || exFill(pick(SAY_LINES, turnNow(), 'say-lines')));

	/** A word was changed by hand: the hint about the words has done its job. */
	function change(next: Partial<SaidHere>) {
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
		<input id="{id}-t" bind:value={text} maxlength="200" autocomplete="off" enterkeyhint="go" placeholder={ex('say')} aria-describedby={read || rest ? `${id}-h` : undefined} oninput={() => ((own = {}), (problem = ''))} />
	</div>
	{#if read && phone.current}
		<div class="card ways ways-said" id="{id}-h">
			<button type="button" aria-haspopup="dialog" aria-label="Name: {read.name}" onclick={() => ((draft = read.name), naming?.show())}><span class="menu-label">Name</span><span class="menu-note">{read.name}</span></button>
			{#each parts as p (p.id)}
				<MenuButton label="{p.name}: {p.now.alone}" menuLabel={p.name} items={p.choices.map((c) => ({ label: c.alone, checked: c.key === p.now.key, onselect: () => change(c.change) }))}>
					{#snippet trigger()}<span class="menu-label">{p.name}</span><span class="menu-note">{p.now.alone}</span>{/snippet}
				</MenuButton>
			{/each}
		</div>
	{:else if read}
		<p class="ob-said" id="{id}-h">
			<strong><InlineText value={read.name} editing label="Name" onsave={(v) => change({ name: v })} /></strong>
			{#each parts as p (p.id)}
				{#if p.id === 'area' && kind === 'track'}<span aria-hidden="true">·</span><span>logged any day, never missed</span>{/if}
				<span aria-hidden="true">·</span>
				{@render word(p)}
				{#if p.id === 'kind' && kind === 'stop'}{#if read.limit}<span aria-hidden="true">·</span><span>{limitWords(read.limit)}.</span>{/if}<span>A slip is logged when it happens.</span>{/if}
				{#if p.id === 'kind' && kind === 'track' && read.unit}<span>in {read.unit}</span>{/if}
			{/each}
			{#if kind === 'track' && !areas.length}<span aria-hidden="true">·</span><span>logged any day, never missed</span>{/if}
		</p>
		{#if !quiet}<Hint id="start-say-words" />{/if}
	{:else if rest}<p class="field-hint meta" id="{id}-h">{rest}</p>{/if}
	{#if problem}<p class="error meta" role="alert">{problem}</p>{/if}
	<!-- On a phone it comes with the rows: until then there is nothing to start. -->
	{#if read || !phone.current}<div class="ob-go"><button class:primary={!!read} aria-disabled={busy || !read}>{busy ? 'Starting…' : 'Start tracking'}</button></div>{/if}
	{#if read && phone.current}<p class="meta muted">{kindSays}Everything else is on its page, once it is started.</p>{/if}
</form>
<!-- Beside the form: Enter in the name closes the sheet, and starts nothing. -->
{#if read && phone.current}
	<Sheet title="Name" bind:this={naming}>
		<input bind:value={draft} aria-label="Name" maxlength="120" autocomplete="off" enterkeyhint="done" oninput={() => change({ name: draft.trim() || said?.name })} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), naming?.close())} />
		<button type="button" class="sheet-act" onclick={() => naming?.close()}>Done</button>
	</Sheet>
{/if}

{#snippet word(p: SaidPart)}
	<label class="word"
		><span class="vh">{p.name}</span><span class="shown" aria-hidden="true">{p.now.said}</span><select value={p.now.key} onchange={(e) => change(p.choices.find((c) => c.key === e.currentTarget.value)?.change ?? {})}
			>{#each p.choices as c (c.key)}<option value={c.key}>{c.said}</option>{/each}</select
		></label
	>
{/snippet}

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
