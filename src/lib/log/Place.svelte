<script lang="ts">
	// One place in a log that is done in rows (sets): its line while it is folded; while it is open,
	// what is done above, the one open row (SetEntry), and what is still to come.
	import type { Snippet } from 'svelte';
	import MenuButton, { type Way } from '#lib/ui/MenuButton.svelte';
	import { noteOf, quoted } from '#lib/row-note.ts';
	import type { Offer } from './guide';
	import SetEntry from './SetEntry.svelte';
	import { besideRows, cap, difference, lastText, ownRows, partOf, rowMark, rowName, rowText, rowsName, rowsText, skippedName, unitOf, type LogField, type RowState } from './run';

	let {
		name,
		fields,
		sets,
		base,
		previous,
		head,
		recap,
		words = { one: 'set', many: 'sets' },
		open,
		folded,
		stage,
		toFinish,
		logged,
		menu,
		targetOf,
		carried,
		onopen,
		onunfold,
		ondone,
		ontick,
		onvalue,
		onnote,
		moreOf,
		onmore,
		onadd,
		onremove,
		onfinish,
		once,
		extra,
		text,
		body
	}: {
		name: string;
		fields: LogField[];
		sets: RowState[];
		/** What each row started with. */
		base: RowState[];
		/** What each row was last time. */
		previous: Record<string, unknown>[];
		/** The plan in words, under the name. */
		head: string;
		/** Last time in words, before anything is done here. */
		recap: string;
		words?: { one: string; many: string };
		/** The open row, when it is here. */
		open: number | null;
		folded: boolean;
		/** Logging, correcting a finished log, or only looking. */
		stage: 'run' | 'correct' | 'read';
		/** Nothing is left to log anywhere. */
		toFinish: boolean;
		/** The row that was just logged here; the act says so and takes no press for a moment. */
		logged: number | null;
		menu: (Way | '-')[];
		targetOf: (id: string) => number | undefined;
		/** A Task swapped in that has no last time starts from the Task it replaced, in these fields: "From Bench press". */
		carried?: { from: string; ids: string[] };
		onopen: (row: number | null) => void;
		onunfold: () => void;
		ondone: (row: number, keyboard: boolean) => void;
		ontick: (row: number, on: boolean) => void;
		onvalue: (row: number, id: string, v: unknown) => void;
		/** A note written on a row; left out where rows take none. */
		onnote?: (row: number, text: string) => void;
		/** What can follow a row straight on (a drop), and that it was asked for or is to go again; left out where nothing can. */
		moreOf?: (row: number) => Offer | null;
		onmore?: (row: number) => void;
		onadd: () => void;
		onremove: () => void;
		onfinish: () => void;
		/** Fields that are filled in once, not per row. */
		once?: Snippet;
		extra?: Snippet;
		/** What a row says, when its values stand elsewhere (the stations of a round). */
		text?: (row: number) => string;
		/** What the open row holds in place of fields. Such rows are the plan's: none are added here. */
		body?: Snippet<[number]>;
	} = $props();
	const textAt = (k: number) => (text ? text(k) : rowText(fields, sets[k].values));

	const id = $props.id();
	let ledger = $state(false);
	let all = $state(false);
	const SHOWN = 3;

	const done = $derived(sets.filter((s) => s.done));
	const left = $derived(sets.findIndex((s) => !s.done));
	const above = $derived(open === null ? [] : sets.slice(0, open));
	const below = $derived(open === null ? [] : sets.map((_, k) => k).slice(open + 1));
	const numbers = $derived(fields.filter((f) => ['number', 'count', 'duration'].includes(f.type)));

	const bases = $derived(besideRows(sets, base, (r) => r.values));
	const lasts = $derived(besideRows(sets, previous, (v) => v));
	const deltas = (k: number) => numbers.map((f) => difference(sets[k].values[f.id], bases[k]?.values[f.id] ?? lasts[k]?.[f.id], unitOf(f))).filter(Boolean).join(', ');
	const lastOf = (k: number) => lastText(fields, sets, k, previous);
	/** The sets among them: what hangs on one is part of it. */
	const own = $derived(ownRows(sets));
	const foldWords = $derived(
		left < 0 && sets.length
			? `✓ ${text ? `${own.length} ${words.many}` : rowsText(fields, sets)}`
			: done.length
				? `${own.filter((s) => s.done).length} of ${own.length} done${text ? '' : ` · next ${textAt(left)}`}`
				: head || `${own.length} ${words.many}`
	);
	const ledgerWords = $derived.by(() => {
		const d = above.filter((s) => s.done);
		if (!d.length) return above.length ? `${cap(words.one)} ${ownRows(above).map((_, k) => k + 1).join(', ')} not done` : recap;
		const k = above.findLastIndex((s) => s.done);
		const notes = above.filter((s) => noteOf(s.values)).length;
		return [rowsName(above, words.one, words.many), text ? '' : rowsText(fields, d), d.length <= 2 ? deltas(k) : '', notes ? `${notes} ${notes === 1 ? 'note' : 'notes'}` : '', skippedName(sets, words.one)].filter(Boolean).join(' · ');
	});
	const newest = $derived(above.findLastIndex((s) => s.done));
</script>

{#snippet rowWords(k: number)}
	<span class="num"><span class="vh">{cap(rowName(sets, k, words.one))}</span><span aria-hidden="true">{rowMark(sets, k)}</span></span>
					<span class="lg-press-text">
						<span class="lg-val"><bdi dir="ltr">{textAt(k) || '–'}</bdi></span>
						{#if sets[k].done ? deltas(k) : lastOf(k)}<span class="label lg-line"><bdi dir="ltr">{sets[k].done ? deltas(k) : `Last ${lastOf(k)}`}</bdi></span>{/if}
						{#if sets[k].done}<span class="vh">, done</span>{/if}
						{#if noteOf(sets[k].values)}<span class="label lg-row-note" class:whole={stage === 'read'}>{quoted(noteOf(sets[k].values))}</span>{/if}
					</span>
{/snippet}

{#snippet row(k: number)}
	<li class="row lg-row" class:done={sets[k].done} class:part={!!partOf(sets, k)}>
		<div class="card link">
			<span class="slot"></span>
			<div class="content">
				{#if stage === 'read'}<div class="lg-press">{@render rowWords(k)}</div>
				{:else}<button type="button" class="lg-bare lg-press" onclick={() => onopen(k)}>{@render rowWords(k)}</button>{/if}
			</div>
			<div class="verb">
				{#if stage === 'read'}{sets[k].done ? '✓' : ''}
				{:else}<input type="checkbox" class="tick hit" checked={sets[k].done} aria-label="{cap(rowName(sets, k, words.one))} of {name} done" onchange={(e) => ontick(k, e.currentTarget.checked)} />{/if}
			</div>
		</div>
	</li>
{/snippet}

{#if folded}
	<div class="card lg-head link">
		<span class="slot"></span>
		<div class="content">
			<h2 class="name lg-fold-h">
				<button aria-expanded="false" class="lg-bare lg-fold" type="button" onclick={onunfold}
					><span aria-hidden="true" class="chev">›</span><span class="lg-fold-text"><span>{name}</span> <span class="meta lg-fold-words"><bdi dir="ltr">{foldWords}</bdi></span></span></button
				>
			</h2>
		</div>
	</div>
{:else}
	<div class="card lg-head">
		<span class="slot"></span>
		<div class="content">
			<h2 class="name">{name}</h2>
			{#if head}<p class="meta-line"><bdi dir="ltr">{head}</bdi></p>{/if}
			{#if extra}{@render extra()}{/if}
		</div>
		{#if menu.length && stage !== 'read'}<div class="verb"><MenuButton class="quiet glyph lg-more" label="More for {name}" items={menu} /></div>{/if}
	</div>
	<div class="shelf lg-shelf">
		{#if open === null}
			<ul class="elist lg-above" aria-label="{cap(words.many)} of {name}">
				{#each sets as _, k (k)}{@render row(k)}{/each}
			</ul>
		{:else}
			{#if above.length}
				<div class="lg-ledger">
					<button type="button" class="fold lg-ledger-fold" aria-expanded={ledger} aria-controls="{id}-above" aria-label="{above.length} {above.length === 1 ? words.one : words.many} above" onclick={() => (ledger = !ledger)}
						><span aria-hidden="true" class="chev">›</span></button
					>
					<button type="button" class="lg-bare lg-ledger-words" onclick={() => onopen(newest >= 0 ? newest : open! - 1)}><span class="label lg-words"><bdi dir="ltr">{ledgerWords}</bdi></span></button>
					{#if newest >= 0 && stage !== 'read'}
						<input type="checkbox" class="tick hit" checked aria-label="{cap(rowName(sets, newest, words.one))} of {name} done" onchange={(e) => {
							e.currentTarget.checked = true;
							ontick(newest, false);
						}} />
					{/if}
				</div>
				<ul class="elist lg-above" id="{id}-above" hidden={!ledger} aria-label="{cap(words.many)} of {name}, above">
					{#each above as _, k (k)}{@render row(k)}{/each}
				</ul>
			{:else if ledgerWords}
				<div class="lg-ledger lg-ledger-plain"><span class="label">{ledgerWords}</span></div>
			{/if}
			<!-- A finished log can hold a Task with no rows: opened, it only offers to add one. -->
			{#if sets[open]}
				<div class="lg-slot">
					<SetEntry {name} {fields} {sets} {base} {previous} {words} {open} {stage} {toFinish} {logged} {targetOf} {carried} {onopen} {ondone} {onvalue} {onnote} more={moreOf?.(open)} {onmore} {onfinish} {text} {body} />
				</div>
			{/if}
			{#if below.length}
				<ul class="elist lg-below" aria-label="{cap(words.many)} of {name}, still to come">
					{#each all ? below : below.slice(0, SHOWN) as k (k)}{@render row(k)}{/each}
				</ul>
				{#if below.length > SHOWN && !all}
					<button type="button" class="shelf-fold lg-more-rows" aria-expanded="false" onclick={() => (all = true)}><span class="chev" aria-hidden="true">›</span> {below.length - SHOWN} more {words.many}</button>
				{/if}
			{/if}
		{/if}
		{#if stage !== 'read' && !body}
			<div class="lg-foot">
				<button type="button" class="quiet" onclick={onadd}>Add {words.one}</button>
				<!-- A row done by mistake goes too: its tick goes with it, and the band's Undo brings both back. -->
				{#if sets.length}<button type="button" class="quiet" onclick={onremove}>Remove {words.one} {own.length}</button>{/if}
			</div>
		{/if}
		{#if once}<div class="lg-once">{@render once()}</div>{/if}
	</div>
{/if}

<style>
	p,
	h2 {
		margin: 0;
	}
</style>
