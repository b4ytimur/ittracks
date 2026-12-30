<script lang="ts">
	// One place of a log on a phone that is done in rows (sets, rounds): a card with its name and what it was last time,
	// and every row in sight, each its number, its values in boxes and a circle that logs it (LogCircle). A tap on a box
	// opens the place's sheet at that row, where the numbers are large; a tap on the name opens it at the next one to do.
	import type { Snippet } from 'svelte';
	import LogCircle from '#lib/ui/LogCircle.svelte';
	import { cap, type Cell } from './run';

	let {
		id,
		name,
		last = '',
		depth = 0,
		rows,
		words = { one: 'set', many: 'sets' },
		live = true,
		onopen,
		ontick,
		children
	}: {
		/** The place's key, on the card for whatever looks for it (a gap Finish found, focus after a swap). */
		id: string;
		name: string;
		/** What it was last time, in words, at the end of the name's line. */
		last?: string;
		/** How far in it stands: a Task inside another. */
		depth?: number;
		/** `note`: what is written on it, in the words to show. */
		rows: { done: boolean; cells: Cell[]; note?: string; /** "set 2", "set 2, drop". */ name: string; /** Before it: its number, or the mark of what it is instead (a drop on the set over it, a warm-up). */ mark: string; part: boolean }[];
		words?: { one: string; many: string };
		/** Whether a row can be logged or taken back; a day that is only looked at shows what was done. */
		live?: boolean;
		/** Open the sheet, at a row or at the next one to do. */
		onopen: (row: number | null) => void;
		ontick: (row: number, on: boolean) => void;
		/** Its sheet. */
		children: Snippet;
	} = $props();
</script>

<section class="card lg-table" data-place={id} aria-label={name} style:--depth={depth}>
	<h2 class="lg-table-head"><button type="button" class="name" aria-haspopup="dialog" onclick={() => onopen(null)}><span>{name}</span>{#if last}<span class="meta num"><bdi dir="ltr">{last}</bdi></span>{/if}</button></h2>
	<ul aria-label="{cap(words.many)} of {name}">
		{#each rows as r, k (k)}
			{@const said = `${r.name} of ${name}`}
			<li class:done={r.done} class:part={r.part}>
				<span class="meta num" aria-hidden="true">{r.mark}</span>
				<div class="lg-cells">
					{#each r.cells as c (c.id)}<button type="button" class="lg-cell num" class:blank={c.blank} aria-haspopup="dialog" aria-label="{cap(said)}: {c.said}" onclick={() => onopen(k)}><bdi dir="ltr">{c.text}</bdi></button>{/each}
				</div>
				<LogCircle
					name={said}
					act={live ? { label: 'Done', onselect: () => ontick(k, true) } : undefined}
					done={r.done ? { said: 'Done', skipped: false } : undefined}
					undo={live ? { label: 'Undo', onselect: () => ontick(k, false) } : undefined}
				/>
				{#if r.note}<button type="button" class="lg-table-note" aria-haspopup="dialog" onclick={() => onopen(k)}><span class="vh">{cap(said)}, note: </span><span>{r.note}</span></button>{/if}
			</li>
		{/each}
	</ul>
	{@render children()}
</section>
