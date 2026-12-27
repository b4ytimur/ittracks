<script lang="ts">
	// The fields of a schedule with days of its own: fixed weekdays, N times a week or month,
	// every N days, or a rotation of Variants. The habit's own schedule and each of its phases
	// are this same component, so the two can't drift apart.
	//
	// `kind` is what the "How often" picker shows. The page can add its own choices (`more`,
	// such as phases or a group); while one of those is picked, `value` keeps the last schedule
	// of days of its own, and the page renders the rest.
	//
	// A rotation has an order of its own, apart from the Variant list: a list of turns, each a
	// Variant and the rest days after it, moved by their grips. A Variant can take more than one
	// turn (A, B, A, C), and an order made elsewhere (an assistant, a template) stays as it was.
	import type { PlainScheduleForm } from '#lib/forms.ts';
	import { weekdayNames } from '#lib/describe.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { readPhone } from '#lib/wide.ts';
	import EditableList from './EditableList.svelte';
	import Hint from './Hint.svelte';
	import SheetPart from './SheetPart.svelte';
	import SheetPick from './SheetPick.svelte';
	import { fitVariants, isPlainKind, nextTurn, plainOfKind, rejoined, type Turn } from './schedule';

	let {
		value = $bindable(),
		kind = $bindable(value.kind),
		variants,
		more = [],
		quick = [],
		quickOn = null,
		onquick,
		inPhase = false,
		hint = true,
		start,
		showStart = true,
		label = 'How often'
	}: {
		value: PlainScheduleForm;
		kind?: string;
		variants: { id: string; name: string }[];
		/** More choices for the picker, after the four kinds of days of its own. */
		more?: { value: string; label: string }[];
		/**
		 * Whole schedules picked by their name ("Weekdays"), with the one it is now. On a phone they are the picker's first
		 * choices, so how often is asked once; on a wider screen the page has them as buttons over it.
		 */
		quick?: { value: string; label: string }[];
		quickOn?: string | null;
		onquick?: (value: string) => void;
		/**
		 * Inside a phase: its hints stand with the habit's own schedule, so phases never stack them, and a Variant added to
		 * the habit doesn't join its rotation.
		 */
		inPhase?: boolean;
		/** Whether its hint may stand: false while the page shows another one in the same place. */
		hint?: boolean;
		/** The day a new every-N-days schedule or rotation starts on. */
		start: string;
		/** Show the schedule's own start date (a phase starts on the phase's first day instead). */
		showStart?: boolean;
		label?: string;
	} = $props();

	const phone = readPhone();
	/** A kind picked by hand stays the answer, also while its days are those of a whole schedule. */
	let byKind = $state(false);
	const picked = $derived(phone.current && quickOn && !byKind ? quickOn : kind);
	function answer(next: string) {
		byKind = !quick.some((q) => q.value === next);
		if (byKind) pick(next);
		else onquick?.(next);
	}

	/** The last schedule of each kind, so switching back keeps what was set, with the habit's Variants at that time. */
	const memo = new Map<string, { kept: PlainScheduleForm; had: string[] }>();

	function pick(next: string) {
		if (isPlainKind(value.kind)) memo.set(value.kind, { kept: $state.snapshot(value), had: variants.map((v) => v.id) });
		kind = next;
		if (!isPlainKind(next) || next === value.kind) return;
		const back = memo.get(next);
		// The habit's own rotation gives a Variant added since a turn at its end; a phase's keeps the turns it had.
		const s = back ? (inPhase ? back.kept : rejoined(back.kept, back.had, variants)) : plainOfKind(next, $state.snapshot(value), variants, start);
		value = fitVariants(s, variants);
	}

	const many = $derived(variants.length > 1);
	const shown = $derived(isPlainKind(kind));

	/** Fixed weekdays with one Variant: a day on or off. */
	function toggleDay(d: number) {
		if (value.kind !== 'weekly' || !variants[0]) return;
		const days = { ...value.days };
		if (days[d]) delete days[d];
		else days[d] = variants[0].id;
		value.days = days;
	}
	/** The schedule's own start shows once it is asked for, or once it is another day than Started on. */
	let ownDay = $state(false);

	function toggleWeekday(d: number) {
		if (value.kind !== 'rotation') return;
		value.weekdays = value.weekdays.includes(d) ? value.weekdays.filter((x) => x !== d) : [...value.weekdays, d].sort();
	}
	// ----- A rotation's own order: its turns -----
	/** A key for each turn, so a turn keeps its row (and the focus on its grip) while it moves. Not state: the turns are. */
	let turnKeys: string[] = [];
	let keyCount = 0;
	/** The turns as the list shows them: each with its key and place. An order changed from outside gets keys to fit. */
	const turns = $derived.by(() => {
		const order = value.kind === 'rotation' ? value.order : [];
		while (turnKeys.length < order.length) turnKeys.push(`t${keyCount++}`);
		turnKeys.length = order.length;
		return order.map((o, i) => ({ variantId: o.variantId, restDays: o.restDays, key: turnKeys[i], i }));
	});
	const nameOf = (id: string) => variants.find((v) => v.id === id)?.name ?? 'a Variant';
	/** A rotation by week: each turn is a week on the weekdays picked, with no rest days of its own. */
	const byWeek = $derived(value.kind === 'rotation' && value.step === 'week');
	/** A turn added to the habit's own order: its hint (+ Turn) is done with. */
	const taught = () => !inPhase && retireHint('habit-rotation-order');

	function setOrder(next: Turn[], keys: string[]) {
		if (value.kind !== 'rotation') return;
		turnKeys = keys;
		value.order = next;
	}
	function moveTurns(keys: string[]) {
		const byKey = new Map(turns.map((t) => [t.key, t]));
		setOrder(
			keys.map((k) => ({ variantId: byKey.get(k)!.variantId, restDays: byKey.get(k)!.restDays })),
			[...keys]
		);
	}
	function addTurn() {
		if (value.kind !== 'rotation') return;
		setOrder([...value.order, nextTurn(value.order, variants)], [...turnKeys, `t${keyCount++}`]);
		taught();
	}
	/** The last turn stays: a rotation always has one. */
	function removeTurn(i: number) {
		if (value.kind !== 'rotation' || value.order.length < 2) return;
		setOrder(
			value.order.filter((_, j) => j !== i),
			turnKeys.filter((_, j) => j !== i)
		);
	}
	function setTurn(i: number, change: Partial<Turn>) {
		if (value.kind !== 'rotation') return;
		value.order = value.order.map((o, j) => (j === i ? { ...o, ...change } : o));
	}
</script>

{#snippet ownStart(words: string)}
	{#if showStart && 'start' in value}
		{#if phone.current}
			<SheetPart name="Counted from" control>
				<input class="w-text" type="date" bind:value={() => ('start' in value ? value.start : start), (v) => 'start' in value && (value.start = v)} />
				{#snippet after()}{#if 'start' in value && value.start === start}<p class="part-note meta">The day it started.</p>{/if}{/snippet}
			</SheetPart>
		{:else if ownDay || value.start !== start}
			<label>{words} <input class="w-text" type="date" bind:value={value.start} /></label>
		{:else}
			<p class="meta muted">Counted from the day it started. <button type="button" class="link" onclick={() => (ownDay = true)}>Count from another day</button></p>
		{/if}
	{/if}
{/snippet}

{#snippet whichVariant(t: { variantId: string; i: number })}
	<!-- A Variant that is gone has left the order already (the editor drops its turns), so this is always one of them. -->
	<select value={t.variantId} onchange={(e) => setTurn(t.i, { variantId: e.currentTarget.value })} aria-label="Variant in turn {t.i + 1}">
		{#each variants as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
	</select>
{/snippet}

{#snippet kinds()}
	<option value="weekly">On fixed weekdays</option>
	<option value="frequency">A number of times per week or month</option>
	<option value="interval">Every few days</option>
	<option value="rotation">Rotate through Variants</option>
	{#each more as m (m.value)}<option value={m.value}>{m.label}</option>{/each}
{/snippet}

{#snippet weekdays()}
	{#if shown && value.kind === 'weekly' && !many}
		<!-- One Variant: a day is on or off. -->
		<div class="chips week" role="group" aria-label="Days it is on">
			{#each weekdayNames as day, d (day)}
				<button type="button" class="toggle" aria-pressed={!!value.days[d]} onclick={() => toggleDay(d)}>{day}</button>
			{/each}
		</div>
	{:else if shown && value.kind === 'frequency'}
		<div class="row">
			<label>Times <input class="w-num" type="number" min="1" max="31" bind:value={value.times} /></label>
			<label class="grow"
				>Per
				<select bind:value={value.period}>
					<option value="week">week</option>
					<option value="month">month</option>
				</select>
			</label>
		</div>
	{:else if shown && value.kind === 'interval'}
		<div class="row">
			<label>Every N days <input class="w-num" type="number" min="1" max="365" bind:value={value.every} /></label>
		</div>
	{:else if shown && value.kind === 'rotation'}
		<label
			>Rotate by
			<select bind:value={value.step}>
				<option value="variant">{phone.current ? 'Rest days between' : 'Variant, with rest days between them'}</option>
				<option value="week">{phone.current ? 'A new one each week' : 'Week: a different Variant each week'}</option>
			</select>
		</label>
	{/if}
{/snippet}

<SheetPart name={label} control wide="label" after={weekdays}>
	<select value={picked} onchange={(e) => answer(e.currentTarget.value)}>
		{#if phone.current && quick.length}
			<optgroup label="Often used">{#each quick as q (q.value)}<option value={q.value}>{q.label}</option>{/each}</optgroup>
			<optgroup label="Days of its own">{@render kinds()}</optgroup>
		{:else}{@render kinds()}{/if}
	</select>
</SheetPart>

{#if shown && value.kind === 'weekly' && many}
	<SheetPart name="On which days">
		{#each weekdayNames as day, d (day)}
			<div class="row weekday">
				<span style="width: 3rem">{day}</span>
				<select
					class="grow"
					value={value.days[d] ?? ''}
					onchange={(e) => {
						if (value.kind !== 'weekly') return;
						const v = e.currentTarget.value;
						const days = { ...value.days };
						if (v) days[d] = v;
						else delete days[d];
						value.days = days;
					}}
					aria-label="Variant on {day}"
				>
					<option value="">Rest</option>
					{#each variants as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
				</select>
			</div>
		{/each}
	</SheetPart>
{:else if shown && value.kind === 'interval'}
	{@render ownStart('Counted from')}
{:else if shown && value.kind === 'rotation'}
	<SheetPart name="Order" note={byWeek ? 'Each turn is a week.' : 'With the rest days after each turn.'}>
		<div class="turns">
			{#if !phone.current}<span class="label">{byWeek ? 'Order: each turn is a week' : 'Order, with the rest days after each turn'}</span>{/if}
			<Hint id="habit-rotation-order" when={!inPhase && hint} />
			<EditableList
				items={turns}
				key={(t) => t.key}
				label={(t) => `turn ${t.i + 1}, ${nameOf(t.variantId)}`}
				rowCard
				density="compact"
				ariaLabel="Order of the rotation"
				onmove={turns.length > 1 ? (_, keys) => moveTurns(keys) : undefined}
				onremove={turns.length > 1 ? (t) => removeTurn(t.i) : undefined}
			>
				{#snippet row(t)}
					<div class="turn">
						<span class="num">{byWeek ? `Week ${t.i + 1}` : `${t.i + 1}.`}</span>
						{#if many && phone.current}
							<label class="turn-what">{@render whichVariant(t)}</label>
						{:else if many}
							{@render whichVariant(t)}
						{:else}
							<span>{nameOf(t.variantId)}</span>
						{/if}
						{#if !byWeek}
							<label class="rest"
								>then rest
								<input
									type="number"
									min="0"
									max="30"
									class="w-num"
									value={t.restDays}
									oninput={(e) => setTurn(t.i, { restDays: Math.max(0, Math.min(30, Math.round(Number(e.currentTarget.value) || 0))) })}
									aria-label="Rest days after turn {t.i + 1}, {nameOf(t.variantId)}"
								/>
								{t.restDays === 1 ? 'day' : 'days'}</label
							>
						{/if}
					</div>
				{/snippet}
			</EditableList>
			<button type="button" class="add-turn" onclick={addTurn}>+ Turn</button>
		</div>
	</SheetPart>
	{#if value.step === 'variant'}
		<SheetPart name="If you miss a day" wide="group">
			<SheetPick
				label="If you miss a day"
				value={value.onMiss}
				onpick={(v) => value.kind === 'rotation' && (value.onMiss = v)}
				options={[
					{ value: 'wait', label: 'Wait', note: 'the Variant stays due until you do it' },
					{ value: 'skip', label: 'Skip ahead to the next Variant' }
				]}
			/>
		</SheetPart>
	{:else}
		<SheetPart name="On which days">
			<div class="chips week" role="group" aria-label="Days it is on">
				{#each weekdayNames as day, d (day)}
					<button type="button" class="toggle" aria-pressed={value.weekdays.includes(d)} onclick={() => toggleWeekday(d)}>{day}</button>
				{/each}
			</div>
		</SheetPart>
	{/if}
	{@render ownStart('Rotation starts on')}
{/if}

{#if shown && (value.kind === 'frequency' || value.kind === 'interval') && many}
	<SheetPart name="Variant" control wide="label">
		<!-- A Variant that is gone saves as the first one, so it shows as the first one too. -->
		<select
			value={variants.some((v) => 'variantId' in value && v.id === value.variantId) ? value.variantId : variants[0]?.id}
			onchange={(e) => 'variantId' in value && (value.variantId = e.currentTarget.value)}
		>
			{#each variants as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
		</select>
	</SheetPart>
{/if}

<style>
	/* The order: its label, the turns, and + Turn under them, a label's 4 apart. */
	.turns {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-tight);
	}
	/* On the ground the turns float (EL.2), so + Turn keeps a row's gap (16) under them, for their shadows. Inside a form
	   card (a line's card in the full editor) they are flat, a label's 4 apart. */
	.add-turn {
		align-self: flex-start;
		margin-block-start: calc(var(--space-group) - var(--space-tight));
	}
	:global(:is(.card, .shelf, dialog)) .add-turn {
		margin-block-start: 0;
	}
	/* One turn on one line where it fits: its place, the Variant (taking what is left), the rest days. */
	.turn {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-inline);
	}
	.turn > select {
		flex: 1 1 auto;
		width: auto;
	}
	.rest {
		display: inline-flex;
		align-items: center;
		gap: var(--space-tight);
		color: var(--ink);
	}
	/* On a phone: which Variant on the first line, its rest days on the second. */
	.turn-what {
		flex: 1 1 60%;
		margin: 0;
	}
	.turn-what > select {
		inline-size: 100%;
		color: var(--ink);
		text-align: start;
		text-align-last: start;
	}
	.rest > input {
		margin-top: 0;
	}
</style>
