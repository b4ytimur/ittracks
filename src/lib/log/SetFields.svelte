<script lang="ts">
	// The values of one row of a place (a set): each number between a large − and +, its few choices side by side, then the
	// rest. It says why a number differs from where it started. What logs the row is the caller's (SetEntry, Guide).
	import NumberField from '#lib/ui/NumberField.svelte';
	import { readerFor } from '#lib/time-text.ts';
	import { units } from '#lib/units-here.ts';
	import { besideRows, difference, partOf, rowName, unitOf, type Field, type LogField, type RowState } from './run';

	let {
		name,
		fields,
		sets,
		base,
		words = { one: 'set', many: 'sets' },
		open,
		disabled = false,
		empty = '',
		targetOf,
		carried,
		onvalue,
		onenter
	}: {
		/** The place's Task. */
		name: string;
		fields: LogField[];
		sets: RowState[];
		/** What each row started with. */
		base: RowState[];
		words?: { one: string; many: string };
		/** Which of the rows. */
		open: number;
		disabled?: boolean;
		/** What a number's box shows while it holds none. */
		empty?: string;
		targetOf: (id: string) => number | undefined;
		/** A Task swapped in that has no last time starts from the Task it replaced, in these fields: "From Bench press". */
		carried?: { from: string; ids: string[] };
		onvalue: (row: number, id: string, v: unknown) => void;
		/** Enter in a box: on to what comes next. */
		onenter: (e: KeyboardEvent) => void;
	} = $props();

	const id = $props.id();
	const numbers = $derived(fields.filter((f) => ['number', 'count', 'duration'].includes(f.type)));
	const pills = $derived(fields.filter((f) => f.type === 'choice' && (f.choices?.length ?? 0) <= 7));
	const others = $derived(fields.filter((f) => !numbers.includes(f) && !pills.includes(f)));

	const bases = $derived(besideRows(sets, base, (r) => r.values));
	const said = $derived(rowName(sets, open, words.one));

	/** Why a number differs from where it would start. */
	function caption(f: Field, k: number): string {
		const v = sets[k].values[f.id];
		const b = bases[k]?.values[f.id];
		const d = difference(v, b, unitOf(f));
		if (d) {
			const from = sets[k].own?.includes(f.id) ? -1 : sets.findLastIndex((s, j) => j < k && !partOf(sets, j) && s.own?.includes(f.id));
			return from >= 0 ? `${d}, as ${rowName(sets, from, words.one)}` : d;
		}
		if (f.prefill === 'target' && v != null && v === targetOf(f.id)) return 'Target';
		return carried?.ids.includes(f.id) && v != null && v === b && !sets[k].own?.includes(f.id) ? `From ${carried.from}` : '';
	}
</script>

<div class="lg-fields">
	{#each numbers as f (f.id)}
		<div class="field" data-field={f.id}>
			<span class="label">{f.name}{unitOf(f) ? ` (${unitOf(f)})` : ''}{f.required ? ', required' : ''}</span>
			<NumberField
				large
				value={sets[open].values[f.id] as number | null}
				step={f.step}
				unit={unitOf(f)}
				label="{f.name} for {name}, {said}"
				caption={caption(f, open)}
				{disabled}
				placeholder={empty}
				min={f.type === 'number' ? -Infinity : 0}
				read={readerFor(unitOf(f), units())}
				onchange={(v) => onvalue(open, f.id, v)}
				{onenter}
			/>
		</div>
	{/each}
	{#each pills as f (f.id)}
		<div class="field lg-span" data-field={f.id} role="group" aria-label="{f.name} for {name}, {said}">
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
				<input id="{id}-{f.id}" value={String(sets[open].values[f.id] ?? '')} oninput={(e) => onvalue(open, f.id, e.currentTarget.value)} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), onenter(e))} />
			{/if}
		</div>
	{/each}
</div>
