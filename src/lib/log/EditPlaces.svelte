<script lang="ts">
	// Change the plan, on a log: the Tasks in plan order with their names and the plan's numbers to change, and on
	// each Task's shelf its rows to drag, folded but the one being logged. The plan changes from now on; a row's place
	// is this log's only. A Task's acts (Replace…, Remove) are in its ⋯, the row's one trailing control (G.5).
	import EditableList from '#lib/ui/EditableList.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { cap, rowsText, type RowState, type Field } from './run';
	import { planNumberIn, type PlanKind } from './plan';

	export interface PlanNumber {
		id: string;
		text: string;
		label: string;
		/** How what is typed is read: "2 min" and "1:30" for a clock or a time, a sign for a number that can go below 0. */
		kind: PlanKind;
		/** The Task's own, not the plan's (a rest): a change reaches every habit that uses the Task, and the line says so. */
		everywhere?: boolean;
	}
	export interface EditPlace {
		id: string;
		name: string;
		/** A Task to rename; none when nothing in the Library fits the place. */
		task: string | null;
		/** A fixed Slot: the plan's Task, which Replace… swaps for another from now on. Null for an auto-filled one. */
		replace: string | null;
		numbers: PlanNumber[];
		rows: { key: string; name: string; one: string; many: string; fields: Field[]; /** Its sets, each with what hangs on it: they move together. */ sets: RowState[][]; /** What each was last time, in words. */ last: string[] }[];
	}
	let {
		places,
		open,
		onorder,
		onname,
		onnumber,
		onrows,
		onremove,
		onadd,
		onreplace
	}: {
		places: EditPlace[];
		/** The Task whose rows show first. */
		open: string | null;
		onorder: (order: string[], moved: string) => void;
		onname: (p: EditPlace, name: string) => void;
		onnumber: (p: EditPlace, id: string, n: number) => void;
		onrows: (key: string, sets: RowState[][], moved: RowState[]) => void;
		onremove: (p: EditPlace) => void;
		/** + Task…: pick a Task from the Library to add, from now on. */
		onadd: () => void;
		/** Replace…: pick another Task for a fixed Slot. */
		onreplace: (p: EditPlace) => void;
	} = $props();
	/** What was typed that holds no number, by place and number, said under its line until it is typed again. */
	let unread = $state<Record<string, string>>({});

	let shown = $state<Record<string, boolean>>({});
	const isOpen = (p: EditPlace) => p.rows.length > 0 && (shown[p.id] ?? p.id === open);
	const actsOf = (p: EditPlace) => [
		...(p.replace ? [{ label: 'Replace…', onselect: () => onreplace(p) }] : []),
		{ label: 'Remove', onselect: () => onremove(p) }
	];

	// Rows have no id of their own; they are the same objects for as long as the page is open.
	const ids = new WeakMap<RowState, string>();
	let next = 0;
	const idOf = ([r]: RowState[]) => ids.get(r) ?? (ids.set(r, String(next++)), ids.get(r)!);
</script>

<EditableList
	items={places}
	key={(p) => p.id}
	label={(p) => p.name}
	rowCard
	holder={(p) => p.rows.length > 0}
	class="lg-page lg-places"
	ariaLabel="What to log"
	onmove={(m, order) => (onorder(order, m.key), true)}
>
	{#snippet actions(p)}<MenuButton class="quiet glyph lg-more" label="More for {p.name}" menuLabel={p.name} items={actsOf(p)} />{/snippet}
	{#snippet row(p)}
		<h2 class="name">{#if p.task}<InlineText editing value={p.name} label="Name of the Task" onsave={(v) => onname(p, v)} />{:else}{p.name}{/if}</h2>
		{#if p.numbers.length}
			<p class="meta-line numbers">
				{#each p.numbers as n (n.id)}
					<InlineText
						editing
						value={n.text}
						label="{n.label} of {p.name}{n.everywhere ? ', in every habit' : ''}"
						maxlength={20}
						onsave={(v) => {
							const x = planNumberIn(v, n.kind);
							unread = { ...unread, [p.id]: x === null ? `“${v}” holds no ${n.kind === 'seconds' || n.kind === 'minutes' ? 'time' : 'number'}, so ${n.label.toLowerCase()} stays as it was.` : '' };
							if (x !== null) onnumber(p, n.id, x);
						}}
					/>
				{/each}
				{#if p.numbers.some((n) => n.everywhere)}<span class="muted" aria-hidden="true">({p.numbers.find((n) => n.everywhere)?.label.toLowerCase()} in every habit)</span>{/if}
			</p>
			{#if unread[p.id]}<p class="meta-line error" role="alert">{unread[p.id]}</p>{/if}
		{/if}
	{/snippet}
	{#snippet children(p)}
		<!-- NestedRow's fold row, first on the shelf: the rows of this log, to put in another order for this log only. -->
		<button type="button" class="shelf-fold meta" aria-expanded={isOpen(p)} aria-label="{cap(p.rows[0].many)} of {p.name}, in this log" onclick={() => (shown[p.id] = !isOpen(p))}
			><span class="chev" aria-hidden="true">›</span>{cap(p.rows[0].many)} in this log</button
		>
		{#each isOpen(p) ? p.rows : [] as r (r.key)}
			{#if p.rows.length > 1}<p class="label">{r.name}</p>{/if}
			<EditableList
				items={r.sets}
				key={idOf}
				label={(s) => `${cap(r.one)} ${r.sets.indexOf(s) + 1}`}
				rowCard
				ariaLabel="{cap(r.many)} of {r.name}"
				onmove={(m, order) => (onrows(r.key, order.map((k) => r.sets.find((s) => idOf(s) === k)!), r.sets.find((s) => idOf(s) === m.key)!), true)}
			>
				{#snippet row(s, ctx)}
					<span class="num"><span class="vh">{cap(r.one)} </span>{ctx.index + 1}</span>
					<span class="lg-val"><bdi dir="ltr">{rowsText(r.fields, s) || '–'}</bdi></span>
					{#if s.every((x) => x.done)}<span class="label">done</span>{:else if r.last[ctx.index]}<span class="label"><bdi dir="ltr">Last {r.last[ctx.index]}</bdi></span>{/if}
				{/snippet}
			</EditableList>
		{/each}
	{/snippet}
</EditableList>
<!-- The end of the list (G.5): the ghost slot, which opens the Library's picker, searched as a swap is. The Task goes at
     the end, from now on. -->
<button type="button" class="ghost-slot add" aria-label="Add a Task, from now on" onclick={onadd}><span aria-hidden="true">+</span><span>Add a Task…</span></button>

<style>
	/* The slot stands a row's gap under the last card; it picks from a list, so it doesn't read as a place to type. */
	.add {
		margin-block-start: var(--space-group);
		cursor: pointer;
	}
	p,
	h2 {
		margin: 0;
	}
	h2 {
		flex: 1;
	}
	.numbers {
		display: flex;
		flex-wrap: wrap;
		flex-basis: 100%;
		gap: 0 var(--space-group);
	}
	/* Several on one line: each rule is as wide as its words. */
	.numbers > :global(button.inline-text)::after {
		width: 0;
	}
	.numbers > :global(input.inline-text) {
		width: 10ch;
	}
	.num {
		min-inline-size: var(--lg-lead);
	}
</style>
