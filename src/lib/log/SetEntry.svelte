<script lang="ts">
	// The one open row of a place (a set, a round): its values, each number between a large − and +, and the act that logs
	// it. It stands in the place's card (Place) and in the place's sheet on a phone (PlaceSheet), and knows neither.
	import { tick, untrack, type Snippet } from 'svelte';
	import { lastNotes, NOTE, noteOf, quoted } from '#lib/row-note.ts';
	import { failedOf } from '#lib/to-failure.ts';
	import type { Offer } from './guide';
	import NoteButton from './NoteButton.svelte';
	import PartButton from './PartButton.svelte';
	import RowNote from './RowNote.svelte';
	import SetFields from './SetFields.svelte';
	import { cap, lastText, leadOf, ownRows, partOf, rowName, rowText, type LogField, type RowState } from './run';

	let {
		name,
		fields,
		sets,
		base,
		previous,
		words = { one: 'set', many: 'sets' },
		open,
		head = true,
		stage,
		toFinish,
		logged,
		targetOf,
		carried,
		onopen,
		ondone,
		onvalue,
		onnote,
		more,
		onmore,
		onfinish,
		text,
		body
	}: {
		/** The place's Task. */
		name: string;
		fields: LogField[];
		sets: RowState[];
		/** What each row started with. */
		base: RowState[];
		/** What each row was last time. */
		previous: Record<string, unknown>[];
		words?: { one: string; many: string };
		/** Which of the rows. */
		open: number;
		/** Say which row it is and what it was last time, over the values. A sheet says it in its own head. */
		head?: boolean;
		/** Logging, correcting a finished log, or only looking. */
		stage: 'run' | 'correct' | 'read';
		/** Nothing is left to log anywhere. */
		toFinish: boolean;
		/** The row that was just logged here; the act says so and takes no press for a moment. */
		logged: number | null;
		targetOf: (id: string) => number | undefined;
		/** A Task swapped in that has no last time starts from the Task it replaced, in these fields: "From Bench press". */
		carried?: { from: string; ids: string[] };
		onopen: (row: number | null) => void;
		ondone: (row: number, keyboard: boolean) => void;
		onvalue: (row: number, id: string, v: unknown) => void;
		/** A note written on a row; left out where rows take none. */
		onnote?: (row: number, text: string) => void;
		/** What can follow the row straight on (a drop), and that it was asked for or is to go again; left out where nothing can. */
		more?: Offer | null;
		onmore?: (row: number) => void;
		onfinish: () => void;
		/** What a row says, when its values stand elsewhere (the stations of a round). */
		text?: (row: number) => string;
		/** What the row holds in place of fields. */
		body?: Snippet<[number]>;
	} = $props();

	const left = $derived(sets.findIndex((s) => !s.done));
	const textAt = (k: number) => (text ? text(k) : rowText(fields, sets[k].values));
	const last = $derived(lastText(fields, sets, open, previous));
	/** "set 2", "set 2, drop". */
	const rowed = $derived(rowName(sets, open, words.one));

	const said = $derived(onnote ? (lastNotes(previous, sets.map((s) => s.values))[open] ?? '') : '');
	const note = $derived(sets[open]?.values[NOTE]);
	/** The note is there to write: a row that has one comes with it open. */
	let noting = $state(false);
	let box = $state<HTMLTextAreaElement | null>(null);
	$effect.pre(() => {
		const k = open;
		noting = untrack(() => !!noteOf(sets[k]?.values));
	});
	async function write() {
		noting = !noting;
		await tick();
		box?.focus();
	}

	const act = $derived.by(() => {
		const row = sets[open];
		if (logged !== null) return { kind: 'busy' as const, label: `Logged ${rowName(sets, logged, words.one)}`, detail: '', primary: false };
		if (!row.done) return { kind: 'done' as const, label: `Done ${rowed}`, detail: textAt(open), primary: true };
		if (stage === 'correct') return { kind: 'close' as const, label: 'Close', detail: '', primary: false };
		if (toFinish) return { kind: 'finish' as const, label: 'Go to Finish', detail: '', primary: false };
		return { kind: 'back' as const, label: left >= 0 ? `Back to ${rowName(sets, left, words.one)}` : 'Go on', detail: '', primary: false };
	});
	function press(e: MouseEvent) {
		if (act.kind === 'busy') return;
		// What is being typed counts.
		(document.activeElement as HTMLElement | null)?.matches('input') && (document.activeElement as HTMLElement).blur();
		if (act.kind === 'done') ondone(open, e.detail === 0);
		else if (act.kind === 'finish') onfinish();
		else onopen(null);
	}
	/** Enter goes to the next field, and from the last one to the act. */
	function next(e: KeyboardEvent) {
		const box = (e.target as HTMLElement).closest('.lg-open')!;
		const stops = [...box.querySelectorAll<HTMLElement>('input, select, .lg-act')];
		stops[stops.indexOf(e.target as HTMLElement) + 1]?.focus();
	}
</script>

<div class="lg-open" role="group" aria-label="{cap(rowed)} of {name}" aria-current="step">
	{#if head}
		<p class="lg-open-head">
			<span class="name">{cap(rowed)}{partOf(sets, open) || leadOf(sets, open) ? '' : ` of ${ownRows(sets).length}`}{failedOf(sets[open].values) ? ' · to failure' : ''}{sets[open].done ? ' · done' : ''}</span>
			{#if last}<span class="label"><bdi dir="ltr">Last {last}</bdi></span>{/if}
		</p>
	{/if}
	{#if said}<p class="label lg-last-note">Last time: {quoted(said)}</p>{/if}
	{#if body}
		{@render body(open)}
	{:else if fields.length}
		<SetFields {name} {fields} {sets} {base} {words} {open} disabled={stage === 'read'} {targetOf} {carried} {onvalue} onenter={next} />
	{/if}
	{#if (onnote || more) && stage !== 'read'}
		<div class="lg-extra">
			{#if more}<PartButton label={more.label} chosen={more.on} mark={more.mark} on="{rowed} of {name}" onclick={() => onmore?.(open)} />{/if}
			{#if onnote}<NoteButton written={!!noteOf(sets[open].values)} on="{rowed} of {name}" aria-expanded={noting} onclick={write} />{/if}
			{#if onnote && noting}<RowNote text={typeof note === 'string' ? note : ''} label="Note on {rowed} of {name}" onwrite={(t) => onnote(open, t)} bind:box />{/if}
		</div>
	{/if}
	{#if stage !== 'read'}
		<button type="button" class="lg-act" class:primary={act.primary} aria-busy={act.kind === 'busy'} aria-disabled={act.kind === 'busy'} onclick={press}>
			<span class="name">{act.label}<span class="vh"> of {name}{act.detail ? ',' : ''}</span></span>
			{#if act.detail}<span class="meta"><bdi dir="ltr">{act.detail}</bdi></span>{/if}
		</button>
	{/if}
</div>

<style>
	p {
		margin: 0;
	}
	.lg-open {
		scroll-margin-block: calc(var(--space-section) * 2) calc(var(--tabbar-clear) + var(--space-inline));
	}
</style>
