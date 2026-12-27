<script lang="ts">
	// Today's To-dos: one card for what is no habit, beside the habits and never in their count. What is for now stands on
	// it, today's apart from what has no day; what waits is under Later, by day; what has stood for over a week with no day
	// folds; and one line asks about the one that has stood longest (todos.ts `shape` says which is which).
	import { onMount, tick } from 'svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import { dayWords, longWords, shape, type Todo, type Waits } from '#lib/todos.ts';
	import TodoBox from './TodoBox.svelte';
	import TodoRow from './TodoRow.svelte';
	import * as act from './sync.svelte';

	let {
		todos,
		done,
		today,
		reminds,
		folded = false,
		onfold,
		later,
		onlater,
		slotOpen = false,
		bare = false
	}: {
		/** As they are now: the page's, with what was changed here (sync `shown`). */
		todos: Todo[];
		/** Ticked in the week before today, the last day first. */
		done: Todo[];
		today: string;
		reminds: boolean;
		folded?: boolean;
		onfold?: () => void;
		/** Later is open. */
		later: boolean;
		onlater: () => void;
		slotOpen?: boolean;
		/** Under a line that says To-dos already (a phone's folded lists): no heading and no card of its own. */
		bare?: boolean;
	} = $props();

	const id = $props.id();
	/** The day the card's question was answered on this device: it asks about one a day. */
	const ASKED = 'ittracks:todo-asked';
	let asked = $state(true);
	onMount(() => {
		try {
			asked = localStorage.getItem(ASKED) === today;
		} catch {
			asked = false;
		}
	});
	function answer(what: () => void) {
		what();
		asked = true;
		// The question goes, and its buttons with it.
		void tick().then(() => slot?.focus({ preventScroll: true }));
		try {
			localStorage.setItem(ASKED, today);
		} catch {
			// No storage here: it asks again after a reload.
		}
	}

	const s = $derived(shape(todos, today, asked));
	const laterCount = $derived(s.later.reduce((n, g) => n + g.todos.filter((t) => !t.doneOn).length, 0));
	const left = $derived([...s.today, ...s.any, ...s.older].filter((t) => !t.doneOn).length);
	/** Done lately, by day; without one brought back. */
	const lately = $derived([...Map.groupBy(done.filter((t) => !todos.some((x) => x.id === t.id && x.doneOn !== t.doneOn)), (t) => t.doneOn!)]);
	let latelyOpen = $state(false);
	let older = $state(false);
	let adding = $state(false);
	/** The lists whose lines show. */
	let open = $state<string[]>([]);
	let slot = $state<HTMLButtonElement>();
	const flip = (k: string) => (open = open.includes(k) ? open.filter((x) => x !== k) : [...open, k]);
	const dayName = (d: string) => dayWords(d, today).replace(/^./, (c) => c.toUpperCase());
	const waitsWord = (w: Waits) => (w === 'someday' ? 'Someday' : w === 'lists' ? 'Lists to use again' : dayName(w));
	async function closed(back: boolean) {
		adding = false;
		if (!back) return;
		await tick();
		slot?.focus();
	}
	let card = $state<HTMLElement>();
	/** Do what may take a to-do from its place. The focus was on it, so it goes to what stands there then: the next one, the one before at the end, or where one is added. */
	async function leave(id: string, what: () => void) {
		const all = () => [...(card?.querySelectorAll<HTMLElement>('.todo') ?? [])];
		const at = all().findIndex((r) => r.dataset.key === id);
		what();
		await tick();
		const now = all();
		(now[at] ?? now[at - 1])?.querySelector<HTMLElement>('.text')?.focus({ preventScroll: true });
		if (!now.length) slot?.focus({ preventScroll: true });
	}
</script>

{#snippet rows(list: Todo[], label: string)}
	<ul aria-label={label}>
		{#each list as t (t.id)}<TodoRow {t} {today} open={open.includes(t.id)} onopen={() => flip(t.id)} leave={(what) => void leave(t.id, what)} />{/each}
	</ul>
{/snippet}

<!-- Focusable from the count in the page's title line, which leads here past the habits. -->
<section class="todos" aria-label="To-dos" id="todos" tabindex="-1">
	{#if !bare}<GroupHeading title="To-dos" {slotOpen} count={folded && left ? String(left) : undefined} {folded} {onfold} />{/if}
	{#if !folded}
		<div class="todo-body" class:card={!bare} bind:this={card}>
			{#if s.today.length}
				<h3 class="meta muted">Today</h3>
				{@render rows(s.today, 'Today')}
			{/if}
			{#if s.any.length}
				{#if s.today.length}<h3 class="meta muted">Any day</h3>{/if}
				{@render rows(s.any, 'Any day')}
			{/if}
			{#if s.older.length}
				<button type="button" class="shelf-fold meta" aria-expanded={older} aria-controls="{id}-o" onclick={() => (older = !older)}><span class="chev" aria-hidden="true">›</span>{s.older.length} {s.today.length || s.any.length ? 'more, ' : ''}here for over a week</button>
				{#if older}<div id="{id}-o">{@render rows(s.older, 'To-dos here for over a week')}</div>{/if}
			{/if}
			{#if adding}<TodoBox {today} {reminds} at="card" onclose={closed} />
			{:else}<button type="button" class="ghost-slot todo-slot" bind:this={slot} onclick={() => (adding = true)}><span aria-hidden="true">+</span><span>Add a to-do</span></button>{/if}
			{#if s.ask && !adding}
				{@const t = s.ask}
				<div class="still" role="group" aria-label="Still to do?">
					<p class="meta">{t.text} has been here for {longWords(t, today)}. Still to do?</p>
					<p class="acts">
						<button type="button" class="quiet" onclick={() => answer(() => act.move(t, { date: today, by: false, time: null, someday: false, repeat: t.repeat }, today))}>Today</button>
						<button type="button" class="quiet" onclick={() => answer(() => act.keep(t, today))}>Keep</button>
						<button type="button" class="quiet" onclick={() => answer(() => act.move(t, { date: null, by: false, time: null, someday: true, repeat: null }, today))}>Someday</button>
						<button type="button" class="quiet" onclick={() => answer(() => act.drop(t, today))}>Delete</button>
					</p>
				</div>
			{/if}
			{#if s.later.length}
				<button type="button" class="shelf-fold meta" aria-expanded={later} aria-controls="{id}-l" onclick={onlater}><span class="chev" aria-hidden="true">›</span><span>Later {#if laterCount}<span class="tag count">{laterCount}</span>{/if}</span></button>
				{#if later}
					<div id="{id}-l">
						{#each s.later as g (g.waits)}
							<h3 class="meta muted">{waitsWord(g.waits)}</h3>
							{@render rows(g.todos, waitsWord(g.waits))}
						{/each}
					</div>
				{/if}
			{/if}
			{#if lately.length}
				<button type="button" class="shelf-fold meta" aria-expanded={latelyOpen} aria-controls="{id}-d" onclick={() => (latelyOpen = !latelyOpen)}><span class="chev" aria-hidden="true">›</span>Done lately</button>
				{#if latelyOpen}
					<div id="{id}-d">
						{#each lately as [day, l] (day)}
							<h3 class="meta muted">{dayName(day)}</h3>
							<ul aria-label="Done {dayWords(day, today)}">
								{#each l as t (t.id)}<li><label class="check"><input type="checkbox" class="tick" checked onchange={() => act.bringBack(t, today)} /> {t.text}</label></li>{/each}
							</ul>
						{/each}
						<p class="meta"><a href="/history">All of it is in History</a></p>
					</div>
				{/if}
			{/if}
		</div>
	{/if}
</section>

<style>
	p,
	ul,
	h3 {
		margin: 0;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	.todo-body {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-tight);
		padding-block: var(--space-inline) var(--space-group);
	}
	.todo-body:not(.card) {
		padding-inline: var(--space-group);
	}
	.todo-body > .ghost-slot {
		margin-block-start: var(--space-tight);
	}
	.shelf-fold {
		min-block-size: var(--control-md);
		padding: 0;
		border: 0;
		background: none;
	}
	h3 {
		margin-block-start: var(--space-inline);
	}
	.todo-body > h3:first-child {
		margin-block-start: 0;
	}
	/* A done one: its tick over the others', and nothing more to do with it. */
	.check {
		min-block-size: var(--target-touch);
		color: var(--ink-muted);
	}
	.still {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-tight) var(--space-group);
		margin-block-start: var(--space-inline);
		padding-block-start: var(--space-inline);
		border-block-start: 1px solid var(--line);
	}
	.still > p:first-child {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-inline) var(--space-group);
	}
</style>
