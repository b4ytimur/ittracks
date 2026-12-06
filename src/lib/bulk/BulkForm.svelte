<script lang="ts">
	// Asks for a bulk action's input from its field specs (fields.ts). One form for every action. A placeholder turns
	// between visits; a unit change asks for another unit of the field's kind and its choices say what each does to a
	// value, from the field's unit to the one typed; an Area that isn't there yet is made here (+ New Area), chosen,
	// and said in the band with Undo.
	import { refreshAll } from '$app/navigation';
	import { showToast } from '#lib/toast.svelte.ts';
	import { ex, exFill } from '#lib/turn.svelte.ts';
	import { units } from '#lib/units-here.ts';
	import { askedFields, fieldUnit, unitExample, unitNear, type FieldOption, type FieldSpec, type FieldSources } from './fields';

	let {
		fields,
		values = $bindable(),
		sources = {}
	}: {
		fields: FieldSpec[];
		values: Record<string, unknown>;
		sources?: FieldSources;
	} = $props();

	const uid = `bf-${Math.random().toString(36).slice(2, 9)}`;

	/** Areas made here and not yet in the page's lists. */
	let made = $state<FieldOption[]>([]);
	const options = (source: string) => [...(sources[source] ?? []), ...(source === 'areas' ? made.filter((m) => !(sources.areas ?? []).some((a) => a.value === m.value)) : [])];
	/** The field a new Area is being named for, and its name. */
	let adding = $state('');
	let name = $state('');
	let problem = $state('');
	const send = (body: object) => fetch('/api/areas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
	async function addArea(key: string) {
		const n = name.trim();
		if (!n) return void (problem = 'Name the Area.');
		const had = options('areas').find((o) => o.label.toLowerCase() === n.toLowerCase());
		if (had) {
			values[key] = had.value;
			adding = name = problem = '';
			return;
		}
		const r = await send({ op: 'add', name: n });
		const a = r?.ok ? ((await r.json()) as { id: string; existed: boolean } | null) : null;
		if (!a) return void (problem = r ? `Couldn’t add ${n}. Try another name.` : `Couldn’t add ${n}: the app couldn’t be reached. Try again.`);
		made = [...made, { value: a.id, label: n }];
		values[key] = a.id;
		adding = name = problem = '';
		if (!a.existed)
			showToast(`Added the Area ${n}. Its colour and icon are on its heading on Habits.`, async () => {
				const back = await send({ op: 'delete', id: a.id });
				if (!back?.ok) return false;
				made = made.filter((m) => m.value !== a.id);
				if (values[key] === a.id) values[key] = null;
				await refreshAll();
			});
	}
	/** The unit the field picked in the input `key` is in now ("kg"), or ''. */
	const unitIn = (key: string) => {
		const spec = fields.find((f) => f.key === key);
		return spec?.kind === 'select' ? fieldUnit(options(spec.source).find((o) => o.value === values[key]), units()) : '';
	};
	const said = (f: Extract<FieldSpec, { kind: 'choice' }>, o: FieldOption) => {
		const e = f.example ? unitExample(o.value, String(values[f.example.unit] ?? ''), units(), unitIn(f.example.field)) : '';
		return e ? `${o.label} (${e})` : o.label;
	};
	/** A text input's placeholder: another unit of the field's kind for a unit change, else this visit's example. */
	const placeholder = (f: Extract<FieldSpec, { kind: 'text' }>) => (f.unitOf && unitNear(unitIn(f.unitOf), units())) || (f.placeholder ? exFill(f.placeholder, f.key) : undefined);
</script>

<div class="fields">
	{#each askedFields(fields, values) as f (f.key)}
		{@const id = `${uid}-${f.key}`}
		{#if f.kind === 'date'}
			<label for={id}>{f.label}</label>
			<input {id} type="date" bind:value={values[f.key]} required />
		{:else if f.kind === 'number'}
			<label for={id}>{f.label}</label>
			<input {id} type="number" bind:value={values[f.key]} min={f.min} max={f.max} step={f.step ?? 1} required />
		{:else if f.kind === 'select'}
			<label for={id}>{f.label}</label>
			<div class="l-cluster">
				<select {id} bind:value={values[f.key]}>
					{#if f.empty !== undefined}<option value={null}>{f.empty}</option>{/if}
					{#each options(f.source) as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
				</select>
				{#if f.source === 'areas' && adding !== f.key}<button type="button" class="quiet" onclick={() => ((adding = f.key), (problem = ''))}>+ New Area</button>{/if}
			</div>
			{#if adding === f.key}
				<div class="l-cluster whole">
					<input
						class="w-text"
						bind:value={name}
						maxlength="40"
						placeholder={ex('area')}
						aria-label="New Area’s name"
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								void addArea(f.key);
							} else if (e.key === 'Escape') {
								e.preventDefault();
								adding = '';
							}
						}}
					/>
					<button type="button" onclick={() => addArea(f.key)}>Add</button>
					<button type="button" class="quiet" onclick={() => (adding = '')}>Cancel</button>
				</div>
				{#if problem}<p class="error hint" role="alert">{problem}</p>{/if}
			{/if}
		{:else if f.kind === 'text'}
			<label for={id}>{f.label}{f.optional ? ' (optional)' : ''}</label>
			<input {id} type="text" bind:value={values[f.key]} placeholder={placeholder(f)} list={f.suggest ? `${id}-list` : undefined} maxlength="120" />
			{#if f.suggest}
				<datalist id="{id}-list">{#each sources[f.suggest] ?? [] as o (o.value)}<option value={o.value}>{o.label}</option>{/each}</datalist>
			{/if}
		{:else if f.kind === 'toggle'}
			<span class="label">{f.label}</span>
			<div class="row" role="radiogroup" aria-label={f.label}>
				<label class="check"><input type="radio" name={id} checked={values[f.key] === true} onchange={() => (values[f.key] = true)} /> {f.on}</label>
				<label class="check"><input type="radio" name={id} checked={values[f.key] === false} onchange={() => (values[f.key] = false)} /> {f.off}</label>
			</div>
		{:else if f.kind === 'choice'}
			<span class="label">{f.label}</span>
			<div class="stack" role="radiogroup" aria-label={f.label}>
				{#each f.options as o (o.value)}
					<label class="check"><input type="radio" name={id} value={o.value} bind:group={values[f.key]} /> {said(f, o)}</label>
				{/each}
			</div>
		{/if}
		{#if f.hint}<p class="muted hint">{f.hint}</p>{/if}
	{/each}
</div>

<style>
	.fields {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--space-inline) var(--space-group);
		align-items: center;
	}
	.label {
		color: var(--ink);
	}
	.check {
		color: var(--ink);
		display: flex;
		gap: var(--space-inline);
		align-items: center;
	}
	.hint,
	.whole {
		grid-column: 1 / -1;
		margin: 0;
	}
	.hint {
		font-size: var(--font-size-meta);
	}
	.l-cluster > select {
		width: auto;
	}
	@media (max-width: 480px) {
		.fields {
			grid-template-columns: 1fr;
		}
	}
</style>
