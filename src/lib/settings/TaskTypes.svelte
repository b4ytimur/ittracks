<script lang="ts">
	// What a new Task can start from: each type's name, what it says, its fields, whether a clock runs between rows and
	// the words for its rows, changed where they stand. The Add a type slot makes one, empty or with another's fields; a
	// field's ⋯ removes it, and the Add a field slot opens a new field's name and kind in its place. A pack's type
	// keeps the fields the pack gave it, so taking the pack out takes the same type away; Copy to change makes one of
	// your own from it.
	import { tick } from 'svelte';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import EditableList from '#lib/ui/EditableList.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import AddSlot from './AddSlot.svelte';
	import { keepRowFocus } from './row-acts';
	import { rowWords } from '#lib/forms.ts';
	import { metricTypes } from '#lib/metric-types.ts';
	import { PACKS } from '#lib/packs.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import { cleanType, copyName, fieldsSaid, newTypeField, optionsFromText, typeFieldsProblem, typeKeyFor, typeNamed, type TaskType, type TaskTypeMetric } from '#lib/task-types.ts';
	import { withShownUnits } from '#lib/units.ts';
	import { units } from '#lib/units-here.ts';

	let { types, plain, problem = $bindable(''), onsave }: { types: TaskType[]; plain: TaskType[]; problem?: string; onsave: (types: TaskType[], said: string) => Promise<unknown> | void } = $props();

	// Outside each line, so a type deleted and brought back with Undo comes back open, as it was.
	let open = $state<Record<string, boolean>>({});
	/** The list last sent, shown and built on until every save of it is done: a quick second change builds on the first. */
	let sent = $state.raw<TaskType[] | null>(null);
	/** Saves sent and not yet done. */
	let underway = 0;
	/** The types as they show: as sent, else as the page has them. */
	const shown = $derived(sent ?? types);
	const current = () => sent ?? ($state.snapshot(types) as TaskType[]);
	function save(list: TaskType[], said: string) {
		sent = list;
		underway++;
		// Once every save is done the page has the list as saved, or as it was when one was refused, which the line says.
		void Promise.resolve(onsave(list, said)).finally(() => {
			if (--underway === 0) sent = null;
		});
	}
	/** The pack a type came with; its fields stay as the pack has them. */
	const packOf = (t: TaskType) => PACKS.find((p) => p.types.some((x) => x.key === t.key)) ?? null;
	/** Every type a new one's name must differ from: these and the plain ones. */
	const everyType = $derived([...shown, ...plain]);
	const KIND: Record<TaskTypeMetric['type'], string> = { number: 'Number', count: 'Count', duration: 'Duration', checkbox: 'Checkbox', choice: 'Choice', text: 'Text' };
	const numeric = (m: TaskTypeMetric) => m.type === 'number' || m.type === 'count' || m.type === 'duration';

	const fieldsOf = (ms: readonly TaskTypeMetric[]) => ms.map((m) => `${m.name}${m.unit ? ` in ${withShownUnits(m.unit, units()) || 'no unit'}` : ''}`).join(', ') || 'nothing to fill in';
	const fields = (t: TaskType) => fieldsOf(t.metrics);
	const inRows = (t: TaskType) => t.metrics.some((m) => m.repeats);
	const words = (t: TaskType) => ({ ...rowWords(), ...t.words });
	/** "a set", "an entry". */
	const article = (w: string) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
	const said = (t: TaskType) =>
		`${fields(t).charAt(0).toUpperCase()}${fields(t).slice(1)}.${inRows(t) ? ` One row is ${article(words(t).rowOne)}${t.restTimerEnabled ? `, with ${article(words(t).betweenName.toLowerCase())} clock between two` : ''}.` : ''}`;

	/** A name refused at its field, by type key, said there. */
	let nameProblem = $state<Record<string, string>>({});
	/** The whole list as it is saved, with `t` changed by `v`. */
	const withChange = (t: TaskType, v: Partial<TaskType>) => current().map((x) => cleanType(x.key === t.key ? { ...x, ...v } : x));
	function change(t: TaskType, v: Partial<TaskType>) {
		if (v.name !== undefined) {
			const other = typeNamed(v.name, everyType, t.key);
			const why = !v.name ? `${t.name} needs a name.` : other ? `Another type is called ${other.name}: give this one a name of its own.` : '';
			nameProblem[t.key] = why;
			if (why) return void (problem = `Not saved: ${why}`);
		}
		if (v.words && Object.values(v.words).some((w) => !w.trim())) return void (problem = 'Not saved: each word needs at least a letter.');
		problem = '';
		// A type stored with an empty word, from before words were checked, goes back to a new Task's word: it would stop every save.
		save(withChange(t, v), `Changed the type ${v.name ?? t.name}.`);
	}

	// ----- Its fields: changed where they stand, each change saved once the fields can be -----

	/** Fields being changed that can't be saved yet (a Choice short of options, a field with no name), by type key. */
	let draft = $state<Record<string, TaskTypeMetric[]>>({});
	/** The type as last sent, so a change builds on the one before it. */
	const latest = (t: TaskType) => current().find((x) => x.key === t.key) ?? t;
	const metricsOf = (t: TaskType) => draft[t.key] ?? latest(t).metrics;
	const waiting = (t: TaskType) => (draft[t.key] ? typeFieldsProblem(draft[t.key]) : '');
	/**
	 * A key for each field shown, by type key, that stays with the field as it moves and changes: changed here along
	 * with the fields, and made again when their number changes elsewhere (another device, an Undo).
	 */
	const fieldKeys: Record<string, string[]> = {};
	let made = 0;
	const newKey = () => `f${made++}`;
	function keysOf(t: TaskType, n: number): string[] {
		const ks = fieldKeys[t.key];
		if (ks?.length === n) return ks;
		return (fieldKeys[t.key] = Array.from({ length: n }, newKey));
	}
	/** The fields as they are now, each with its key. */
	function keyed(t: TaskType) {
		const ms = $state.snapshot(metricsOf(t)) as TaskTypeMetric[];
		return { ms, ks: [...keysOf(t, ms.length)] };
	}
	/** Change the fields: saved at once when they can be, else kept here with what they still need. `keys` go with them. */
	function setFields(t: TaskType, metrics: TaskTypeMetric[], what: string, keys: string[]) {
		fieldKeys[t.key] = keys;
		const why = typeFieldsProblem(metrics);
		if (why) return void (draft[t.key] = metrics);
		delete draft[t.key];
		// What it says follows its fields, unless it was written by hand.
		const was = latest(t);
		const description = was.description === fieldsSaid(was) || was.description === fields(was) ? fieldsSaid({ metrics }) : was.description;
		problem = '';
		save(withChange(t, { metrics, description }), `${what} of the type ${t.name}.`);
	}
	function setField(t: TaskType, k: string, v: Partial<TaskTypeMetric>) {
		const { ms, ks } = keyed(t);
		const i = ks.indexOf(k);
		// A field taken off since changes nothing.
		if (i < 0) return;
		const m = { ...ms[i], ...v };
		// Only a number has a unit and a step; only a Choice has options.
		if (v.type) {
			if (!numeric(m)) Object.assign(m, { unit: '', step: null, times: undefined, better: undefined, sameDay: undefined });
			if (m.type === 'duration' && !m.unit) m.unit = 'min';
			if (m.type !== 'choice') Object.assign(m, { choices: undefined, several: undefined });
			if (m.type !== 'text') Object.assign(m, { long: undefined, starter: undefined, prompts: undefined, promptOrder: undefined });
		}
		ms[i] = Object.fromEntries(Object.entries(m).filter(([, x]) => x !== undefined)) as TaskTypeMetric;
		setFields(t, ms, `Changed ${m.name.trim() || 'a field'}`, ks);
	}
	function removeField(t: TaskType, k: string) {
		const { ms, ks } = keyed(t);
		const i = ks.indexOf(k);
		// A second press on a field already gone removes nothing more.
		if (i < 0) return;
		const [gone] = ms.splice(i, 1);
		setFields(t, ms, `Removed ${gone.name.trim() || 'a field'}`, ks.filter((x) => x !== k));
	}
	/** The fields in the order the list gives, by key, from the fields as they are now. */
	function moveFields(t: TaskType, order: string[]) {
		const { ms, ks } = keyed(t);
		if (order.length !== ks.length || !order.every((k) => ks.includes(k))) return;
		setFields(t, order.map((k) => ms[ks.indexOf(k)]), 'Moved the fields', order);
	}
	/** The field being added to each type: its name, its kind and, for a Choice, its options. A type with one is open in
	 *  its slot's place. */
	type Adding = { name: string; type: TaskTypeMetric['type']; options: string; problem: string };
	let adding = $state<Record<string, Adding>>({});
	const NONE: Adding = { name: '', type: 'number', options: '', problem: '' };
	const addingOf = (t: TaskType) => adding[t.key] ?? NONE;
	const setAdding = (t: TaskType, v: Partial<Adding>) => (adding[t.key] = { ...addingOf(t), ...v });
	/** The new field's name and kind open in the slot's place, on its name; closed, the focus goes back to the slot. */
	async function fieldForm(t: TaskType, on: boolean) {
		if (on) adding[t.key] = { ...NONE };
		else delete adding[t.key];
		await tick();
		document.getElementById(on ? `tf-new-${t.key}` : `tf-add-${t.key}`)?.focus();
	}
	function addField(t: TaskType) {
		const a = addingOf(t);
		const m = newTypeField(a.name, a.type);
		if (a.type === 'choice') m.choices = optionsFromText(a.options);
		const was = keyed(t);
		const ms = [...was.ms, m];
		const why = !m.name ? 'Name the field first.' : typeFieldsProblem(ms);
		if (why) return void setAdding(t, { problem: why });
		adding[t.key] = { ...NONE, type: a.type };
		setFields(t, ms, `Added ${m.name}`, [...was.ks, newKey()]);
		void tick().then(() => document.getElementById(`tf-new-${t.key}`)?.focus());
	}

	// ----- A new type, and a copy of a pack's to change -----

	let making = $state(false);
	let newName = $state('');
	/** The type whose fields the new one starts with, or '' for none. */
	let newFrom = $state('');
	let newProblem = $state('');
	async function startNew() {
		making = true;
		await tick();
		document.getElementById('type-new-name')?.focus();
	}
	/** Make a type of one's own, open where it stands, with focus on its first control: `from` gives its fields, words and countdown. */
	function make(name: string, from: TaskType | null, said: string): boolean {
		const taken = typeNamed(name, everyType);
		newProblem = !name.trim() ? 'Name the type first.' : taken ? `A type called ${taken.name} is there already: give this one a name of its own.` : '';
		if (newProblem) return false;
		const metrics = from ? (structuredClone($state.snapshot(from.metrics)) as TaskTypeMetric[]) : [];
		const key = typeKeyFor(name, current());
		const t: TaskType = {
			key,
			name: name.trim(),
			description: fieldsSaid({ metrics }),
			restTimerEnabled: from?.restTimerEnabled ?? false,
			...(from?.words ? { words: { ...from.words } } : {}),
			metrics
		};
		problem = '';
		open[key] = true;
		if (!metrics.length) adding[key] = { ...NONE };
		save([...current(), t], said);
		void tick().then(() => document.getElementById(metrics.length ? `tn-${key}` : `tf-new-${key}`)?.focus());
		return true;
	}
	function addType() {
		const from = everyType.find((x) => x.key === newFrom) ?? null;
		if (!make(newName, from, `Added the type ${newName.trim()}${from ? `, with the fields of ${from.name}` : ''}. A new Task can start from it.`)) return;
		making = false;
		newName = '';
		newFrom = '';
	}
	function cancelNew() {
		making = false;
		newName = '';
		newProblem = '';
		void tick().then(() => document.getElementById('type-add')?.focus());
	}
	function copyToChange(t: TaskType) {
		const name = copyName(t.name, everyType);
		make(name, t, `Copied ${t.name} as ${name}. Change its fields here; ${t.name} stays as the pack has it.`);
	}
</script>

{#if shown.length}
	<div class="se-sub">
		{#each shown as t (t.key)}
			{@const pack = packOf(t)}
			<SaidLine id="type-{t.key}" label={t.name} words={said(t)} bind:open={() => !!open[t.key], (v) => (open[t.key] = v)} onremove={() => save(current().filter((x) => x.key !== t.key), `Deleted the type ${t.name}. Tasks made from it stay.`)} removeLabel="Delete {t.name}">
				<div class="field">
					<label class="label" for="tn-{t.key}">Name</label>
					<input id="tn-{t.key}" value={t.name} maxlength="40" aria-invalid={nameProblem[t.key] ? 'true' : undefined} aria-describedby={nameProblem[t.key] ? `tn-${t.key}-m` : undefined} onchange={(e) => change(t, { name: e.currentTarget.value.trim() })} />
					{#if nameProblem[t.key]}<p class="error meta" id="tn-{t.key}-m">{nameProblem[t.key]}</p>{/if}
				</div>
				<div class="field">
					<label class="label" for="td-{t.key}">What it says</label>
					<input id="td-{t.key}" value={t.description} maxlength="200" placeholder={fields(t)} aria-describedby="td-{t.key}-h" onchange={(e) => change(t, { description: e.currentTarget.value.trim() || fields(t) })} />
					<p class="field-hint meta" id="td-{t.key}-h">Shown under the types when a new Task starts from one.</p>
				</div>
				{#if pack}
					<div class="l-cluster">
						<p class="meta grow">Its fields come with the {pack.name} pack, so they stay as the pack has them: {fields(t)}.</p>
						<button type="button" onclick={() => copyToChange(t)}>Copy to change</button>
					</div>
				{:else}
					{@render fieldsPart(t)}
				{/if}
				{#if inRows(t)}
					<label class="check"><input type="checkbox" class="pick" checked={t.restTimerEnabled} onchange={(e) => change(t, { restTimerEnabled: e.currentTarget.checked })} /> Start a countdown between two rows</label>
					<div class="se-dates three">
						{#each [['rowOne', 'One row'], ['rowMany', 'Several rows'], ['betweenName', 'The pause between rows']] as const as [k, label] (k)}
							<div class="field"><label class="label" for="{k}-{t.key}">{label}</label><input id="{k}-{t.key}" value={words(t)[k]} maxlength="20" onchange={(e) => change(t, { words: { ...words(t), [k]: e.currentTarget.value.trim() } })} /></div>
						{/each}
					</div>
				{/if}
			</SaidLine>
		{/each}
	</div>
{/if}

{#snippet fieldsPart(t: TaskType)}
	{@const ms = metricsOf(t)}
	{@const ks = keysOf(t, ms.length)}
	{@const a = addingOf(t)}
	<fieldset class="field-group l-stack">
		<legend class="label">Its fields</legend>
		{#if ms.length}
			<EditableList
				items={ms.map((m, i) => ({ m, i, k: ks[i] }))}
				key={(x) => x.k}
				label={(x) => x.m.name || `field ${x.i + 1}`}
				layout="bare"
				ariaLabel="Fields of {t.name}"
				onmove={(_, order) => moveFields(t, order)}
			>
				{#snippet row(x, ctx)}
					{@const m = x.m}
					{@const nth = `field ${x.i + 1}`}
					<!-- Each row's controls are told apart: the name box by its place ("Name of field 2"), the rest by the name in it, or by the place while it has none. -->
					<!-- The grip and the ⋯ keep the row's first line; what lies between wraps under itself. -->
					<div class="type-field">
						<span class="slot">{#if ctx.grip}{@render ctx.grip()}{/if}</span>
						<span class="se-unit parts">
						<input value={m.name} maxlength="120" aria-label="Name of {nth}" placeholder={ex('field', `${t.key}${x.i}`)} onchange={(e) => setField(t, x.k, { name: e.currentTarget.value.trim() })} />
						<select class="w-text" value={m.type} aria-label="Kind of {m.name || nth}" onchange={(e) => setField(t, x.k, { type: e.currentTarget.value as TaskTypeMetric['type'] })}>
							{#each metricTypes as k (k)}<option value={k}>{KIND[k]}</option>{/each}
						</select>
						{#if numeric(m)}
							<input class="w-num" value={m.unit} maxlength="20" aria-label="Unit of {m.name || nth}" placeholder={m.type === 'duration' ? 'min' : ex('unit', t.key)} onchange={(e) => setField(t, x.k, { unit: e.currentTarget.value.trim() })} />
						{/if}
						{#if !(m.type === 'text' && m.long)}
							<label class="check"><input type="checkbox" class="pick" checked={m.repeats} aria-label="For each {words(t).rowOne}: {m.name || nth}" onchange={(e) => setField(t, x.k, { repeats: e.currentTarget.checked })} /> For each {words(t).rowOne}</label>
						{/if}
						</span>
						<span class="se-more"><MenuButton class="quiet glyph" label="More for {m.name || nth}" menuLabel={m.name || nth} items={[{ label: 'Remove', onselect: () => void keepRowFocus(() => removeField(t, x.k)) }]} /></span>
					</div>
					{#if m.type === 'choice'}
						<div class="field type-options">
							<label class="label" for="to-{t.key}-{x.k}">Options of {m.name || nth}, with commas between</label>
							<input id="to-{t.key}-{x.k}" value={(m.choices ?? []).map((c) => c.name).join(', ')} placeholder={ex('optionSet', t.key).replaceAll(' · ', ', ')} onchange={(e) => setField(t, x.k, { choices: optionsFromText(e.currentTarget.value, m.choices) })} />
						</div>
					{/if}
				{/snippet}
			</EditableList>
		{:else}
			<p class="meta muted">No fields: a Task from it is just ticked off. Add one for each value to fill in.</p>
		{/if}
		{#if waiting(t)}<p class="meta" role="status">Not saved yet: {waiting(t)}</p>{/if}
		{#if adding[t.key]}
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Esc from any of its controls closes it back to the slot) -->
			<div class="l-stack new-field" style="--gap: var(--space-inline)" role="group" aria-label="A new field of {t.name}" onkeydown={(e) => e.key === 'Escape' && (e.preventDefault(), fieldForm(t, false))}>
				<div class="se-unit">
					<input id="tf-new-{t.key}" value={a.name} maxlength="120" aria-label="The new field’s name" placeholder="Such as {ex('field', t.key)}" oninput={(e) => setAdding(t, { name: e.currentTarget.value, problem: '' })} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), addField(t))} />
					<select class="w-text" value={a.type} aria-label="The new field’s kind" onchange={(e) => setAdding(t, { type: e.currentTarget.value as TaskTypeMetric['type'] })}>
						{#each metricTypes as k (k)}<option value={k}>{KIND[k]}</option>{/each}
					</select>
					<button type="button" onclick={() => addField(t)}>Add</button>
					<button type="button" class="quiet" onclick={() => fieldForm(t, false)}>Cancel</button>
				</div>
				{#if a.type === 'choice'}
					<div class="field">
						<label class="label" for="tf-opts-{t.key}">Its options, with commas between</label>
						<input id="tf-opts-{t.key}" value={a.options} oninput={(e) => setAdding(t, { options: e.currentTarget.value, problem: '' })} placeholder={ex('optionSet', t.key).replaceAll(' · ', ', ')} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), addField(t))} />
					</div>
				{/if}
				{#if a.problem}<p class="error meta" role="alert">{a.problem}</p>{/if}
			</div>
		{:else}
			<AddSlot id="tf-add-{t.key}" label="Add a field" onclick={() => fieldForm(t, true)} />
		{/if}
		<p class="field-hint meta">Options’ numbers, prompts and the rest are set on a Task; save its fields as a type again to keep them here.</p>
	</fieldset>
{/snippet}

{#if making}
	<div class="se-form l-stack">
		<div class="field">
			<label class="label" for="type-new-name">The new type’s name</label>
			<input
				id="type-new-name"
				bind:value={newName}
				maxlength="40"
				placeholder="Such as {ex('taskType')}"
				aria-invalid={newProblem ? 'true' : undefined}
				aria-describedby={newProblem ? 'type-new-problem' : undefined}
				oninput={() => (newProblem = '')}
				onkeydown={(e) => {
					if (e.key === 'Enter') (e.preventDefault(), addType());
					else if (e.key === 'Escape') (e.preventDefault(), cancelNew());
				}}
			/>
			{#if newProblem}<p class="error meta" id="type-new-problem" role="alert">{newProblem}</p>{/if}
		</div>
		<div class="field">
			<label class="label" for="type-new-from">Start with</label>
			<select id="type-new-from" bind:value={newFrom}>
				<option value="">No fields yet</option>
				{#each everyType as x (x.key)}<option value={x.key}>The fields of {x.name}</option>{/each}
			</select>
		</div>
		<div class="l-cluster">
			<button type="button" onclick={addType}>Add type</button>
			<button type="button" onclick={cancelNew}>Cancel</button>
		</div>
	</div>
{:else}
	<AddSlot id="type-add" label="Add a type" onclick={() => void startNew()} />
{/if}
<p class="meta">Always there: {plain.map((t) => t.name).join(', ')}. A Task’s ⋯ › Save fields as a type adds one too, from its page in the <a href="/library">Library</a>.</p>

<style>
	p {
		margin: 0;
	}
	.three {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	.type-field {
		display: flex;
		align-items: flex-start;
		gap: var(--space-inline);
	}
	.type-field > .parts {
		flex: 1;
	}
	.type-field .slot,
	.type-field > .se-more {
		display: flex;
		align-items: center;
		min-block-size: var(--control-md);
	}
	.type-field .slot {
		width: var(--handle-slot);
	}
	.parts > input:not(.w-num) {
		flex: 1 1 8rem;
		min-inline-size: 0;
	}
	.type-options {
		margin-inline-start: calc(var(--handle-slot) + var(--space-inline));
		margin-block-start: var(--space-tight);
	}
</style>
