<script lang="ts">
	// One to-do: the box ticks it and nothing else does; its words, and a list's lines, change where they stand; › opens a
	// list; ⋯ says when. Its line under the words says only what isn't plain from the heading it stands under.
	// What takes it from its place goes through `leave`, so the focus moves on to what stands there then.
	import { tick as settled } from 'svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import MenuButton, { type Way } from '#lib/ui/MenuButton.svelte';
	import { readLines } from '#lib/say/todo.ts';
	import { ASK_AFTER, dayWords, daysAhead, isNow, itemWords, longWords, nextDay, OLD_AFTER, repeatWords, shortDay, sinceWords, stood, TODO_MAX, type Repeat, type Todo } from '#lib/todos.ts';
	import { daysBetween, weekday } from '#lib/engine/dates.ts';
	import * as act from './sync.svelte';

	let { t, today, open = false, onopen, leave }: { t: Todo; today: string; /** Its lines show, when it is a list. */ open?: boolean; onopen: () => void; /** Do what may take it from its place. */ leave: (what: () => void) => void } = $props();

	const id = $props.id();
	let editing = $state(false);
	let planning = $state(false);
	let words = $state<HTMLButtonElement>();
	let plan = $state<HTMLElement>();
	let lines = $state('');

	const now = $derived(isNow(t, today));
	const ticked = $derived(t.items.filter((i) => i.done).length);
	const note = $derived(
		[
			t.list ? itemWords(t.items) : '',
			t.doneOn ? '' : t.date && t.date < today ? sinceWords(t.date, today, t.by) : t.by && t.date !== today ? `by ${dayWords(t.date!, today)}${t.time ? ` at ${t.time}` : ''}` : t.time ? `at ${t.time}` : '',
			t.repeat ? repeatWords(t.repeat) : '',
			t.repeat && t.doneOn ? `again ${dayWords(nextDay(t.repeat, t.date ?? t.doneOn, t.doneOn), today)}` : '',
			// One with no day says how long it has been here, once that is long.
			now && !t.doneOn && !t.date && daysBetween(stood(t), today) >= OLD_AFTER ? (daysBetween(stood(t), today) >= ASK_AFTER ? `here for ${longWords(t, today)}` : 'here since last week') : ''
		]
			.filter(Boolean)
			.join(' · ')
	);

	const to = (date: string | null, someday = false) => leave(() => act.move(t, { date, by: false, time: date ? t.time : null, someday, repeat: date ? t.repeat : null }, today));
	const ways = $derived.by((): (Way | '-')[] => [
		...(t.date === today ? [] : [{ label: 'Today', onselect: () => to(today) }]),
		...(t.someday ? [{ label: 'Any day', value: 'On your To-dos until it’s done', onselect: () => to(null) }] : []),
		...daysAhead(today)
			.filter((d) => d.date !== t.date)
			.map((d) => ({ label: `${d.label}, ${shortDay(d.date)}`, onselect: () => to(d.date) })),
		{ label: 'Day, time and repeat…', onselect: openPlan },
		...(t.someday ? [] : t.list ? [{ label: 'Keep for next time', onselect: () => leave(() => act.stow(t, today)) }] : [{ label: 'Someday', value: 'No day, under Later', onselect: () => to(null, true) }]),
		'-',
		{ label: 'Rename', onselect: edit },
		...(t.list ? [] : [{ label: 'Make it a list', onselect: () => (act.makeList(t, today), onopen()) }]),
		...(t.repeat && t.repeat.kind !== 'year' ? [{ label: 'Make it a habit', onselect: () => leave(() => void act.toHabit(t, today, t)) }] : []),
		{ label: 'Delete', onselect: () => leave(() => act.drop(t, today)) }
	]);

	let place = $state<HTMLElement>();
	/** At the end of the words, not over them: most often one is put right, and one wrong key would lose all of them. */
	function type(box: HTMLInputElement | null | undefined) {
		box?.focus();
		box?.setSelectionRange(box.value.length, box.value.length);
	}
	async function edit() {
		editing = true;
		await settled();
		type(place?.querySelector('input'));
	}
	async function close() {
		editing = false;
		await settled();
		if (document.activeElement === document.body) words?.focus();
	}

	// ----- its day, time and repeat, under the row -----
	let date = $state('');
	let by = $state(false);
	let time = $state('');
	let repeat = $state('');
	/** A day half typed is no day yet ("0002-03-01"): what repeats goes by today until it is one. */
	const on = $derived(/^2\d{3}-\d\d-\d\d$/.test(date) ? date : today);
	const repeats = $derived.by((): Repeat[] => {
		const l: Repeat[] = [{ kind: 'every', every: 1 }, { kind: 'days', days: [0, 1, 2, 3, 4] }, { kind: 'days', days: [weekday(on)] }, { kind: 'every', every: 14 }, { kind: 'month', day: Number(on.slice(8)) }, { kind: 'year', month: Number(on.slice(5, 7)), day: Number(on.slice(8)) }];
		return t.repeat && !l.some((r) => repeatWords(r) === repeatWords(t.repeat!)) ? [t.repeat, ...l] : l;
	});
	async function openPlan() {
		date = t.date ?? '';
		by = t.by;
		time = t.time ?? '';
		repeat = t.repeat ? repeatWords(t.repeat) : '';
		planning = true;
		await settled();
		plan?.querySelector<HTMLElement>(':is(select, input):not(:disabled)')?.focus({ preventScroll: true });
		// Clear of the band and the tabs, which stand over the foot of the screen.
		plan?.scrollIntoView({ block: 'center' });
	}
	/** Closed with nothing changed: the focus goes back to the words. */
	async function cancel() {
		planning = false;
		await settled();
		words?.focus({ preventScroll: true });
	}
	function save(e: SubmitEvent) {
		e.preventDefault();
		const r = repeats.find((x) => repeatWords(x) === repeat) ?? null;
		planning = false;
		const day = date ? on : time || r ? today : null;
		leave(() => act.move(t, { date: day, by: by && !r, time: time || null, someday: false, repeat: r }, today));
	}

	/** The line whose words are open. */
	let lining = $state<string | null>(null);
	let inside = $state<HTMLElement>();
	async function editLine(i: string) {
		lining = i;
		await settled();
		type(inside?.querySelector<HTMLInputElement>('li input:not(.tick)'));
	}
	async function closeLine(i: string) {
		lining = null;
		await settled();
		if (document.activeElement === document.body) inside?.querySelector<HTMLElement>(`[data-line="${i}"] .text`)?.focus();
	}
	/** Taken off: the focus goes on to the line in its place, or to where one is added. */
	async function dropLine(i: string) {
		const at = t.items.findIndex((x) => x.id === i);
		act.dropLine(t, i, today);
		await settled();
		const l = inside?.querySelectorAll<HTMLElement>('li .glyph') ?? [];
		(l[at] ?? l[at - 1] ?? inside?.querySelector<HTMLElement>('input'))?.focus({ preventScroll: true });
	}

	function addLines(e: SubmitEvent) {
		e.preventDefault();
		const l = readLines(lines);
		if (!l.length) return;
		lines = '';
		act.addLines(t, l, today);
	}
</script>

<li class="todo" class:off={!!t.doneOn} data-key={t.id}>
	<div class="line">
		<label class="box"><input type="checkbox" class="tick" checked={!!t.doneOn} onchange={() => act.tick(t, today)} aria-label={t.text} aria-describedby={note ? `${id}-n` : undefined} /></label>
		<div class="words" bind:this={place}>
			{#if editing}<InlineText value={t.text} bind:open={() => editing, (v) => (v ? void edit() : void close())} label="Words of {t.text}" maxlength={TODO_MAX} onsave={(v) => act.rename(t, v, today)} />
			{:else}<button type="button" class="text" bind:this={words} aria-label="Change {t.text}" onclick={edit}><span>{t.text}</span></button>{/if}
			{#if note}<p class="meta muted" id="{id}-n">{note}</p>{/if}
		</div>
		{#if t.list}<button type="button" class="fold" aria-expanded={open} aria-controls="{id}-l" aria-label="{open ? 'Close' : 'Open'} {t.text}" onclick={onopen}><span class="chev" aria-hidden="true">›</span></button>{/if}
		<span class="more"><MenuButton class="quiet glyph" label="More for {t.text}" menuLabel={t.text} items={ways} /></span>
	</div>
	{#if planning}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Escape closes it from any of its fields) -->
		<form class="plan" bind:this={plan} aria-label="When: {t.text}" onsubmit={save} onkeydown={(e) => e.key === 'Escape' && (void cancel(), e.stopPropagation())}>
			<label><span class="vh">On that day, or by it</span><select bind:value={by} disabled={!!repeat}><option value={false}>On</option><option value={true}>By</option></select></label>
			<label><span class="vh">Day</span><input type="date" min={t.date && t.date < today ? t.date : today} max="2999-12-31" bind:value={date} /></label>
			<label>Time <input type="time" bind:value={time} /></label>
			<label>Repeats <select bind:value={repeat}><option value="">never</option>{#each repeats as r (repeatWords(r))}<option value={repeatWords(r)}>{repeatWords(r)}</option>{/each}</select></label>
			<span class="acts"><button>Save</button><button type="button" class="quiet" onclick={cancel}>Cancel</button></span>
		</form>
	{/if}
	{#if t.list && open}
		<div class="inside" id="{id}-l" bind:this={inside}>
			{#if t.items.length}
				<ul aria-label={t.text}>
					{#each t.items as i (i.id)}
						<li class:off={i.done} data-line={i.id}>
							<label class="box"><input type="checkbox" class="tick" checked={i.done} onchange={() => act.tickLine(t, i.id, !i.done, today)} aria-label={i.text} /></label>
							<div class="words">
								{#if lining === i.id}<InlineText value={i.text} bind:open={() => true, (v) => !v && void closeLine(i.id)} label="Words of {i.text}" maxlength={TODO_MAX} onsave={(v) => act.renameLine(t, i.id, v, today)} />
								{:else}<button type="button" class="text" aria-label="Change {i.text}" onclick={() => editLine(i.id)}><span>{i.text}</span></button>{/if}
							</div>
							<button type="button" class="quiet glyph" aria-label="Take {i.text} off {t.text}" onclick={() => dropLine(i.id)}><span aria-hidden="true">×</span></button>
						</li>
					{/each}
				</ul>
			{/if}
			<form class="ghost-slot todo-slot" onsubmit={addLines}>
				<span aria-hidden="true">+</span>
				<input class="inline-text name" bind:value={lines} maxlength="1000" autocomplete="off" enterkeyhint="done" aria-label="Add to {t.text}" placeholder="Add to this list" />
				{#if lines.trim()}<button>Add</button>{/if}
			</form>
			{#if t.items.length && !t.someday}
				<!-- Both stay while the list is open, so nothing moves under a finger once it is unticked. -->
				<p class="foot"><button type="button" class="quiet" aria-disabled={!ticked && !t.doneOn} onclick={() => (ticked || t.doneOn) && act.untick(t, today)}>Untick all</button><button type="button" class="quiet" onclick={() => leave(() => act.stow(t, today))}>Keep for next time</button></p>
			{/if}
		</div>
	{/if}
</li>

<style>
	p,
	ul {
		margin: 0;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	.todo {
		--row: calc(10 * var(--pitch)); /* 40px; a finger gets 44 */
	}
	@media (pointer: coarse) {
		.todo {
			--row: var(--target-touch);
		}
	}
	.line,
	.inside li {
		display: flex;
		align-items: flex-start;
		gap: var(--space-inline);
	}
	.line {
		position: relative;
	}
	/* The tick's target reaches into the card's padding, away from the words, so a near miss on them never ticks. */
	.box {
		flex: none;
		display: grid;
		place-content: center end;
		inline-size: calc(var(--control-sm) + var(--space-group));
		block-size: var(--row);
		margin: 0 0 0 calc(-1 * var(--space-group));
		cursor: pointer;
	}
	.words {
		flex: 1;
		min-inline-size: 0;
	}
	.text {
		display: block;
		max-inline-size: 100%;
		min-block-size: var(--row);
		padding: calc((var(--row) - 1lh) / 2) 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		overflow-wrap: anywhere;
		cursor: text;
	}
	/* Its target reaches over the line under it; the ring is for the words. */
	.text:focus-visible {
		outline: none;
	}
	.text > span {
		display: block;
		border-radius: var(--radius-mark);
	}
	.text:focus-visible > span {
		outline: var(--focus-width) solid var(--focus-ring);
		outline-offset: var(--focus-width);
	}
	.words > :global(input.inline-text) {
		margin-block: calc((var(--row) - 1lh) / 2 - var(--slot-pad));
	}
	/* The line under the words is close to them, and its own air is under it. */
	.words > .meta {
		margin-block: calc((1lh - var(--row)) / 4) var(--space-inline);
	}
	@media (hover: hover) {
		.text:hover {
			text-decoration: underline dashed var(--line-control);
			text-underline-offset: 4px;
		}
	}
	.off {
		color: var(--ink-muted);
	}
	.line > .fold {
		flex: none;
		min-inline-size: var(--control-md);
		min-block-size: var(--row);
		justify-content: center;
		cursor: pointer;
	}
	/* The menu hangs from its button, not from under the row's second line. */
	.more {
		position: relative;
		flex: none;
		display: grid;
		margin-block: calc((var(--row) - var(--control-sm)) / 2);
	}
	/* Under the words' column: a list's lines, and its day, time and repeat while they are open. */
	.inside,
	.plan {
		margin-inline-start: calc(var(--control-sm) + var(--space-inline));
		padding-block-end: var(--space-inline);
	}
	/* A line's tick has the whole indent to be hit in: in a shop it is what is pressed. */
	.inside .box {
		inline-size: calc(2 * var(--control-sm) + var(--space-inline));
		margin-inline-start: calc(-1 * (var(--control-sm) + var(--space-inline)));
	}
	.inside li > :global(.glyph) {
		align-self: center;
	}
	.inside .ghost-slot {
		margin-block-start: var(--space-tight);
	}
	.foot,
	.plan,
	.acts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-inline) var(--space-group);
	}
	.foot {
		margin-block-start: var(--space-inline);
	}
	.plan > label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-inline);
		max-inline-size: 100%;
		margin: 0;
	}
	.plan :is(input, select) {
		inline-size: auto;
		min-inline-size: 0;
	}
</style>
