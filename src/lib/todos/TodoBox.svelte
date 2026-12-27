<script lang="ts">
	// Where a to-do is written: one line, read as it is typed (say/todo.ts) and read back under it, with its day and how it
	// repeats as words that can be changed. It stays open for the next one; Esc closes it, and so does leaving it empty.
	// In a phone's sheet it is one part of it, there as long as the sheet is. A screen reader hears the same, once the
	// typing stops.
	import { oftenEnough, daysAhead, dayWords, repeatWords, shortDay } from '#lib/todos.ts';
	import { readTodo, type SaidTodo } from '#lib/say/todo.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import { add, toHabit } from './sync.svelte';

	let {
		today,
		at = 'page',
		reminds = false,
		begun = $bindable(false),
		onclose
	}: {
		today: string;
		/** Where it stands: opened on the page, in the To-dos' card, or in a sheet. In the last two it says itself what was
		 *  added, where it was written, and the band keeps out of the way. In a sheet it waits for a tap to be typed in. */
		at?: 'page' | 'card' | 'sheet';
		/** A time reminds: there is somewhere to send a reminder to. */
		reminds?: boolean;
		/** Whether one is being written, to read. */
		begun?: boolean;
		/** Closed; `back` when by the keyboard, so focus goes back to what opened it. */
		onclose: (back: boolean) => void;
	} = $props();
	const beside = $derived(at !== 'page');

	type When = Pick<SaidTodo, 'text' | 'date' | 'by' | 'time' | 'someday' | 'repeat'>;
	const id = $props.id();
	let text = $state('');
	let box = $state<HTMLInputElement>();
	let form = $state<HTMLElement>();
	/** Words changed by hand; they hold while what is typed says the same day. */
	let own = $state<{ of: string; when: Partial<When> } | null>(null);
	/** Asked to be a habit instead. It holds while what is typed repeats as a habit can. */
	let wanted = $state(false);
	let picking = $state(false);
	/** The time by the clock, while today is still the day by it: "at 10" said at five is for tomorrow. */
	const clock = () => {
		const n = new Date();
		const two = (x: number) => String(x).padStart(2, '0');
		return `${n.getFullYear()}-${two(n.getMonth() + 1)}-${two(n.getDate())}` === today ? `${two(n.getHours())}:${two(n.getMinutes())}` : null;
	};
	const said = $derived(text.trim() ? readTodo(text, today, clock()) : null);
	const of = $derived(said ? JSON.stringify([said.text, said.date, said.by, said.time, said.someday, said.repeat]) : '');
	const read = $derived(said && { ...said, ...(own?.of === of ? own.when : {}) });
	const habit = $derived(wanted && !!read?.repeat && read.repeat.kind !== 'year');
	const change = (when: Partial<When>) => (own = { of, when: { ...(own?.of === of ? own.when : {}), ...when } });

	$effect(() => {
		begun = !!read;
	});
	$effect(() => {
		if (at === 'sheet') return;
		box?.focus({ preventScroll: beside });
		// In the card it may open near the foot of the screen: what is read back under it needs room above the tabs.
		if (beside) box?.scrollIntoView({ block: 'center' });
	});
	/** What was just added from here, until the next one is begun. */
	let just = $state<ReturnType<typeof add> | null>(null);
	/** It is out of sight (its sheet closed): what was added before is no news the next time. Words not added yet stay. */
	export const rest = () => void (just = null);

	const days = $derived([{ value: today, label: 'today' }, ...daysAhead(today).map((d) => ({ value: d.date, label: `${d.label.toLowerCase()}, ${shortDay(d.date)}` }))]);
	const dayValue = $derived(!read ? '' : read.someday ? 'someday' : `${read.by ? 'by:' : ''}${read.date ?? 'any'}`);
	const dayWord = $derived(!read ? '' : read.someday ? 'someday' : !read.date ? 'any day' : `${read.repeat ? 'from ' : read.by ? 'by ' : ''}${dayWords(read.date, today)}`);
	function pickDay(v: string) {
		picking = v === 'pick';
		if (picking) return;
		// No day after all: what looked like one belongs to the words, so they come back as they were typed.
		if (v === 'any') change({ text: said?.whole, date: null, by: false, time: null, someday: false, repeat: null });
		else if (v === 'someday') change({ text: said?.text, date: null, by: false, time: null, someday: true, repeat: null });
		else change({ text: said?.text, date: v.replace('by:', ''), by: v.startsWith('by:'), time: said?.time, someday: false });
	}
	/** What it comes to, after its words. */
	const place = $derived(
		!read
			? ''
			: habit
				? 'Counts in your day and keeps a streak'
				: [
						read.items.length ? `a list of ${read.items.length}: ${read.items.join(', ')}` : '',
						read.time ? (reminds ? 'reminds you then' : 'no reminder until you turn them on in Settings') : '',
						read.someday ? 'waits under Later' : !read.date ? 'stays until it’s done' : read.date <= today ? '' : read.by ? 'on your To-dos until then' : 'under Later until then'
					]
						.filter(Boolean)
						.join(' · ')
						.replace(/^./, (c) => c.toUpperCase())
	);

	/** All of it in one line, said once the typing stops. */
	const heard = $derived(!read ? '' : [read.text, read.repeat && `${habit ? 'a habit, ' : ''}${repeatWords(read.repeat)}`, habit ? '' : dayWord, !habit && read.time ? `at ${read.time}` : '', place].filter(Boolean).join(', '));
	let spoken = $state('');
	$effect(() => {
		const words = heard;
		const t = setTimeout(() => (spoken = words), 700);
		return () => clearTimeout(t);
	});

	/** Leaving it empty closes it. With a finger or a button down that waits for its release: else the page would move under it. */
	let pressed = false;
	function left() {
		if (pressed) addEventListener('pointerup', () => setTimeout(() => onclose(false)), { once: true });
		else setTimeout(() => onclose(false));
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!read) return;
		const asHabit = habit;
		const made = !asHabit || (await toHabit(read, today));
		// What became of a habit is said by the band, which a sheet lies over.
		if (asHabit && at === 'sheet') onclose(false);
		if (!made) return;
		const added = asHabit ? null : add(read, today, beside);
		just = beside ? added : null;
		text = '';
		own = null;
		wanted = picking = false;
		if (!asHabit || at !== 'sheet') box?.focus();
	}
</script>

<svelte:window onpointerdowncapture={() => (pressed = true)} onpointerupcapture={() => (pressed = false)} onpointercancelcapture={() => (pressed = false)} />

{#snippet line(cls: string)}
	<input
		class={cls}
		bind:this={box}
		bind:value={text}
		maxlength="200"
		autocomplete="off"
		enterkeyhint="done"
		aria-label="Add a to-do"
		aria-describedby={read ? undefined : `${id}-h`}
		placeholder={ex('todo')}
		onkeydown={(e) => {
			if (e.key !== 'Escape') return;
			e.preventDefault();
			onclose(true);
		}}
	/>
{/snippet}

<!-- What was read, or what was just added, or what can be written. -->
{#snippet under()}
	{#if read}
		<p class="said">
			<strong>{read.text}</strong>
			{#if read.repeat}
				<span aria-hidden="true">·</span>
				<label class="word"
					><span class="vh">How often</span><span class="shown" aria-hidden="true">{habit ? `a habit, ${repeatWords(read.repeat)}` : repeatWords(read.repeat)}</span><select
						value={habit ? 'habit' : 'repeat'}
						onchange={(e) => {
							wanted = e.currentTarget.value === 'habit';
							if (e.currentTarget.value === 'once') change({ repeat: null });
							if (e.currentTarget.value === 'typed') pickDay('any');
						}}><option value="repeat">{repeatWords(read.repeat)}, as a to-do</option>{#if read.repeat.kind !== 'year'}<option value="habit">{repeatWords(read.repeat)}, as a habit with a streak</option>{/if}<option value="once">just once</option>{#if said && said.whole !== said.text}<option value="typed">not a repeat: keep the words as typed</option>{/if}</select
					></label
				>
			{/if}
			{#if !habit}
				<span aria-hidden="true">·</span>
				<label class="word"
					><span class="vh">When</span><span class="shown" aria-hidden="true">{dayWord}</span><select value={dayValue} onchange={(e) => (pickDay(e.currentTarget.value), (e.currentTarget.value = dayValue))}
						><option value="any">{said && said.whole !== said.text ? 'any day, and keep the words as typed' : 'any day, until it’s done'}</option
						>{#if read.date && read.date > today && !read.repeat}<option value={read.date}>on {dayWords(read.date, today)}</option><option value="by:{read.date}">by {dayWords(read.date, today)}, on your To-dos until then</option>{/if}{#each days.filter((d) => d.value !== read.date || read.date === today || !!read.repeat) as d (d.value)}<option value={d.value}>{d.label}</option>{/each}{#if read.date && read.repeat && !days.some((d) => d.value === read.date)}<option value={read.date}>{shortDay(read.date)}</option>{/if}<option value="pick">another day…</option><option value="someday">someday</option></select
					></label
				>
				{#if picking}<input type="date" class="todo-date" aria-label="Another day" min={today} value={read.date ?? ''} onchange={(e) => e.currentTarget.value && change({ text: said?.text, date: e.currentTarget.value, someday: false })} />{/if}
				{#if read.time}<span class="num">at {read.time}</span>{/if}
			{/if}
		</p>
		{#if place}<p class="meta muted">{place}</p>{/if}
		{#if read.repeat && !habit && oftenEnough(read.repeat)}<p class="meta muted">That often, a habit may suit it better: it keeps a streak. <button type="button" class="link" onclick={() => (wanted = true)}>Make it a habit</button></p>{/if}
	{:else if just}
		<p class="meta just" id="{id}-h">{just.words} <button type="button" class="link" onclick={() => (just?.undo(), (just = null), box?.focus())}>Undo</button></p>
	{:else}
		<p class="meta muted" id="{id}-h">Say when, or leave it out: “by Friday”, “every Tuesday”. “Packing: socks, charger” makes a list.</p>
	{/if}
	<p class="vh" role="status">{spoken}</p>
{/snippet}

{#if at === 'sheet'}
	<SheetPart name="To-do">
		<form class="todo-box in-sheet" onsubmit={submit}>
			{@render line('')}
			{@render under()}
			{#if read}<button class="primary">{habit ? 'Add habit' : 'Add to-do'}</button>{/if}
		</form>
	</SheetPart>
{:else}
	<div
		class="todo-box"
		role="group"
		aria-label="Add a to-do"
		bind:this={form}
		onfocusout={(e) => {
			if (!text.trim() && !form?.contains(e.relatedTarget as Node | null)) left();
		}}
	>
		<form class="ghost-slot todo-slot" onsubmit={submit}>
			<span aria-hidden="true">+</span>
			{@render line('inline-text name')}
			{#if read}<button>Add</button>{/if}
		</form>
		{@render under()}
	</div>
{/if}

<style>
	p {
		margin: 0;
	}
	.todo-box {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-tight);
	}
	.ghost-slot:focus-within {
		border-color: var(--ink);
	}
	/* A slot of the To-dos (the box, the card's and a list's): one line tall, its + over the ticks and its words over theirs. */
	:global(.ghost-slot.todo-slot) {
		gap: var(--space-inline);
		min-height: var(--target-touch);
		padding: calc(var(--space-tight) + 1px) calc(var(--space-tight) + 1px) calc(var(--space-tight) + 1px) 0; /* a 32px button in 44 */
	}
	:global(.todo-slot > :first-child) {
		align-self: center;
		width: calc(var(--control-sm) - 1px);
	}
	/* A list's line stays open: it takes the typing rule only while it is typed in. */
	:global(.todo-slot > input:not(:focus)) {
		background-image: none;
	}
	/* The read-back: words on a dashed rule can be changed, as in the box that starts a habit. */
	.said {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-tight);
		min-height: var(--target-min);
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
	/* In a sheet what is read back is there to be tapped: the words are as tall as a thumb needs, and what adds it as wide
	   as the part. */
	.in-sheet :is(.said, .word) {
		min-height: var(--target-touch);
	}
	.in-sheet > .just.meta {
		color: var(--ink);
	}
	.in-sheet > button {
		min-height: var(--target-act);
		margin-block-start: var(--space-tight);
		font-weight: 600;
	}
	@media (hover: hover) {
		.word:hover .shown {
			border-bottom-color: var(--ink);
		}
	}
</style>
