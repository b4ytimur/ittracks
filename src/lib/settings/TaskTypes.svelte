<script lang="ts">
	// What a new Task can start from: its name, what it says, whether a clock runs between rows and the words for its
	// rows are changed here; its fields by saving a Task's fields as a type again, in its place.
	import { untrack } from 'svelte';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import { rowWords } from '#lib/forms.ts';
	import { cleanType, type TaskType } from '#lib/task-types.ts';
	import { withShownUnits } from '#lib/units.ts';
	import { units } from '#lib/units-here.ts';

	let { types, plain, problem = $bindable(''), onsave }: { types: TaskType[]; plain: TaskType[]; problem?: string; onsave: (types: TaskType[], said: string) => void } = $props();

	// Outside each line, so a type deleted and brought back with Undo comes back open, as it was.
	let open = $state<Record<string, boolean>>({});
	let rows = $state(untrack(() => $state.snapshot(types)));
	$effect(() => {
		rows = $state.snapshot(types);
	});
	const fields = (t: TaskType) => t.metrics.map((m) => `${m.name}${m.unit ? ` in ${withShownUnits(m.unit, units()) || 'no unit'}` : ''}`).join(', ') || 'nothing to fill in';
	const inRows = (t: TaskType) => t.metrics.some((m) => m.repeats);
	const words = (t: TaskType) => ({ ...rowWords(), ...t.words });
	const said = (t: TaskType) =>
		`${fields(t).charAt(0).toUpperCase()}${fields(t).slice(1)}.${inRows(t) ? ` One row is a ${words(t).rowOne}${t.restTimerEnabled ? `, with a ${words(t).betweenName.toLowerCase()} clock between two` : ''}.` : ''}`;
	function change(t: TaskType, v: Partial<TaskType>) {
		if (v.name === '') return void (problem = `Not saved: ${t.name} needs a name.`);
		if (v.words && Object.values(v.words).some((w) => !w.trim())) return void (problem = 'Not saved: each word needs at least a letter.');
		problem = '';
		// A type stored with an empty word, from before words were checked, goes back to a new Task's word: it would stop every save.
		onsave(types.map((x) => cleanType((x.key === t.key ? { ...$state.snapshot(x), ...v } : $state.snapshot(x)) as TaskType)), `Changed the type ${v.name ?? t.name}.`);
	}
</script>

{#if rows.length}
	<div class="se-sub">
		{#each rows as t (t.key)}
			<SaidLine id="type-{t.key}" label={t.name} words={said(t)} bind:open={() => !!open[t.key], (v) => (open[t.key] = v)} onremove={() => onsave($state.snapshot(types).filter((x) => x.key !== t.key) as TaskType[], `Deleted the type ${t.name}. Tasks made from it stay.`)} removeLabel="Delete {t.name}">
				<div class="field"><label class="label" for="tn-{t.key}">Name</label><input id="tn-{t.key}" value={t.name} maxlength="40" onchange={(e) => change(t, { name: e.currentTarget.value.trim() })} /></div>
				<div class="field">
					<label class="label" for="td-{t.key}">What it says</label>
					<input id="td-{t.key}" value={t.description} maxlength="200" placeholder={fields(t)} aria-describedby="td-{t.key}-h" onchange={(e) => change(t, { description: e.currentTarget.value.trim() || fields(t) })} />
					<p class="field-hint meta" id="td-{t.key}-h">Shown under the types when a new Task starts from one.</p>
				</div>
				{#if inRows(t)}
					<label class="check"><input type="checkbox" class="pick" checked={t.restTimerEnabled} onchange={(e) => change(t, { restTimerEnabled: e.currentTarget.checked })} /> Start a countdown between two rows</label>
					<div class="se-dates three">
						{#each [['rowOne', 'One row'], ['rowMany', 'Several'], ['betweenName', 'The clock']] as const as [k, label] (k)}
							<div class="field"><label class="label" for="{k}-{t.key}">{label}</label><input id="{k}-{t.key}" value={words(t)[k]} maxlength="20" onchange={(e) => change(t, { words: { ...words(t), [k]: e.currentTarget.value.trim() } })} /></div>
						{/each}
					</div>
				{/if}
			</SaidLine>
		{/each}
	</div>
{/if}
<p class="meta">Always there: {plain.map((t) => t.name).join(', ')}. To add a type, open a Task and save its fields as a type from its ⋯; to change one's fields, save them again “in place of” it.</p>

<style>
	p {
		margin: 0;
	}
	.three {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
</style>
