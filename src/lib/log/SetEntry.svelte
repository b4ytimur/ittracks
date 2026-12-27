<script lang="ts">
	// The one open row of a place (a set, a round): its values, each number between a large − and +, and the act that logs
	// it. It stands in the place's card (Place) and in the place's sheet on a phone (PlaceSheet), and knows neither.
	import type { Snippet } from 'svelte';
	import NumberField from '#lib/ui/NumberField.svelte';
	import { readerFor } from '#lib/time-text.ts';
	import { units } from '#lib/units-here.ts';
	import { cap, difference, rowText, unitOf, type Field, type LogField, type RowState } from './run';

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
		onfinish: () => void;
		/** What a row says, when its values stand elsewhere (the stations of a round). */
		text?: (row: number) => string;
		/** What the row holds in place of fields. */
		body?: Snippet<[number]>;
	} = $props();

	const id = $props.id();
	const left = $derived(sets.findIndex((s) => !s.done));
	const numbers = $derived(fields.filter((f) => ['number', 'count', 'duration'].includes(f.type)));
	const pills = $derived(fields.filter((f) => f.type === 'choice' && (f.choices?.length ?? 0) <= 7));
	const others = $derived(fields.filter((f) => !numbers.includes(f) && !pills.includes(f)));
	const textAt = (k: number) => (text ? text(k) : rowText(fields, sets[k].values));
	const lastText = (k: number) => (previous[k] ? rowText(fields, previous[k]) : '');

	/** Why a number differs from where it would start. */
	function caption(f: Field, k: number): string {
		const v = sets[k].values[f.id];
		const b = base[k]?.values[f.id];
		const d = difference(v, b, unitOf(f));
		if (d) {
			const from = sets[k].own?.includes(f.id) ? -1 : sets.findLastIndex((s, j) => j < k && s.own?.includes(f.id));
			return from >= 0 ? `${d}, as ${words.one} ${from + 1}` : d;
		}
		if (f.prefill === 'target' && v != null && v === targetOf(f.id)) return 'Target';
		return carried?.ids.includes(f.id) && v != null && v === b && !sets[k].own?.includes(f.id) ? `From ${carried.from}` : '';
	}

	const act = $derived.by(() => {
		const row = sets[open];
		if (logged !== null) return { kind: 'busy' as const, label: `Logged ${words.one} ${logged + 1}`, detail: '', primary: false };
		if (!row.done) return { kind: 'done' as const, label: `Done ${words.one} ${open + 1}`, detail: textAt(open), primary: true };
		if (stage === 'correct') return { kind: 'close' as const, label: 'Close', detail: '', primary: false };
		if (toFinish) return { kind: 'finish' as const, label: 'Go to Finish', detail: '', primary: false };
		return { kind: 'back' as const, label: left >= 0 ? `Back to ${words.one} ${left + 1}` : 'Go on', detail: '', primary: false };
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

<div class="lg-open" role="group" aria-label="{cap(words.one)} {open + 1} of {name}" aria-current="step">
	{#if head}
		<p class="lg-open-head">
			<span class="name">{cap(words.one)} {open + 1} of {sets.length}{sets[open].done ? ' · done' : ''}</span>
			{#if lastText(open)}<span class="label"><bdi dir="ltr">Last {lastText(open)}</bdi></span>{/if}
		</p>
	{/if}
	{#if body}
		{@render body(open)}
	{:else if numbers.length || pills.length || others.length}
		<div class="lg-fields">
			{#each numbers as f (f.id)}
				<div class="field" data-field={f.id}>
					<span class="label">{f.name}{unitOf(f) ? ` (${unitOf(f)})` : ''}{f.required ? ', required' : ''}</span>
					<NumberField
						large
						value={sets[open].values[f.id] as number | null}
						step={f.step}
						unit={unitOf(f)}
						label="{f.name} for {name}, {words.one} {open + 1}"
						caption={caption(f, open)}
						disabled={stage === 'read'}
						min={f.type === 'number' ? -Infinity : 0}
						read={readerFor(unitOf(f), units())}
						onchange={(v) => onvalue(open, f.id, v)}
						onenter={next}
					/>
				</div>
			{/each}
			{#each pills as f (f.id)}
				<div class="field lg-span" data-field={f.id} role="group" aria-label="{f.name} for {name}, {words.one} {open + 1}">
					<span class="label">{f.name}{f.required ? ', required' : ''}</span>
					<div class="chips">
						{#each f.choices ?? [] as c (c.id)}
							<button type="button" class="toggle" aria-pressed={sets[open].values[f.id] === c.id} onclick={() => onvalue(open, f.id, sets[open].values[f.id] === c.id ? null : c.id)}>{c.name}</button>
						{/each}
					</div>
				</div>
			{/each}
			{#each others as f (f.id)}
				<div class="field lg-span" data-field={f.id}>
					{#if f.type === 'checkbox'}
						<label class="check"><input type="checkbox" class="tick" checked={!!sets[open].values[f.id]} onchange={(e) => onvalue(open, f.id, e.currentTarget.checked)} /> {f.name}</label>
					{:else if f.type === 'choice'}
						<label class="label" for="{id}-{f.id}">{f.name}</label>
						<select id="{id}-{f.id}" value={sets[open].values[f.id] ?? ''} onchange={(e) => onvalue(open, f.id, e.currentTarget.value || null)}>
							<option value=""></option>
							{#each f.choices ?? [] as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
						</select>
					{:else}
						<label class="label" for="{id}-{f.id}">{f.name}</label>
						<input id="{id}-{f.id}" value={String(sets[open].values[f.id] ?? '')} oninput={(e) => onvalue(open, f.id, e.currentTarget.value)} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), next(e))} />
					{/if}
				</div>
			{/each}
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
