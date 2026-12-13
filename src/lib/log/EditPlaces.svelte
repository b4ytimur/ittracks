<script lang="ts">
	// Change the plan, on a log: the Tasks in plan order with their names and the plan's numbers to change, and
	// inside an open Task its rows to drag. The plan changes from now on; a row's place is this log's only.
	import EditableList from '#lib/ui/EditableList.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import { cap, rowText, type Field, type RowState } from './run';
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
		rows: { key: string; name: string; one: string; many: string; fields: Field[]; sets: RowState[]; previous: Record<string, unknown>[] }[];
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
		onrows: (key: string, rows: RowState[], moved: RowState) => void;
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

	// Rows have no id of their own; they are the same objects for as long as the page is open.
	const ids = new WeakMap<RowState, string>();
	let next = 0;
	const idOf = (r: RowState) => ids.get(r) ?? (ids.set(r, String(next++)), ids.get(r)!);
</script>

<EditableList
	items={places}
	key={(p) => p.id}
	label={(p) => p.name}
	rowCard
	holder={isOpen}
	class="lg-page lg-places floats"
	ariaLabel="What to log"
	onmove={(m, order) => (onorder(order, m.key), true)}
	onremove={(p) => onremove(p)}
>
	{#snippet row(p)}
		<h2 class="name">{#if p.task}<InlineText editing value={p.name} label="Name of the Task" onsave={(v) => onname(p, v)} />{:else}{p.name}{/if}</h2>
		{#if p.replace}<button type="button" class="quiet" aria-label="Replace {p.replace}…" onclick={() => onreplace(p)}>Replace…</button>{/if}
		{#if p.rows.length}<button type="button" class="fold" aria-expanded={isOpen(p)} aria-label="{cap(p.rows[0].many)} of {p.name}" onclick={() => (shown[p.id] = !isOpen(p))}><span aria-hidden="true" class="chev">›</span></button>{/if}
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
		{#each p.rows as r (r.key)}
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
					<span class="lg-val"><bdi dir="ltr">{rowText(r.fields, s.values) || '–'}</bdi></span>
					{#if s.done}<span class="label">done</span>{:else if r.previous[ctx.index]}<span class="label"><bdi dir="ltr">Last {rowText(r.fields, r.previous[ctx.index])}</bdi></span>{/if}
				{/snippet}
			</EditableList>
		{/each}
	{/snippet}
</EditableList>
<!-- The Library's picker, searched as a swap is: the Task goes at the end, from now on. -->
<div class="l-cluster add">
	<button type="button" aria-label="Add a Task, from now on" onclick={onadd}>+ Task…</button>
	<p class="meta muted">Press a number to change it. A time reads 90 s, 2 min or 1:30; 0 or “no” turns a clock off.</p>
</div>

<style>
	.add > p {
		flex: 1 1 14rem;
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
	/* A fold's hit area is its placer's (Disclosure) and its ::before is the focus ring, so Button's area is ::after here. */
	@media (pointer: coarse) {
		.fold {
			position: relative;
		}
		.fold::after {
			content: '';
			position: absolute;
			inset: min(0px, calc((100% - var(--target-touch)) / 2));
		}
	}
</style>
