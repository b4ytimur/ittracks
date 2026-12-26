<script lang="ts">
	// Your measures, each a line inside the line. A formula that doesn't read is not saved, and says
	// why; one that names a field nobody has is, and says that it counts nothing until one does. Your fields are a press
	// away under the formula, a new one can start from a ready one, and one off the list can be put back. The slot at the
	// end opens a new one.
	import { ex } from '#lib/turn.svelte.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { measureStarts } from './starts';
	import AddSlot from './AddSlot.svelte';
	import { tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { online } from '#lib/reachability.ts';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import { statsOp } from '#lib/stats/client.ts';
	import { compile, fieldsOf, FormulaError, FUNCTIONS, formulaProblem } from '#lib/stats/formula.ts';
	import { newId, OVER_TIME, type CustomMeasure, type OverTime } from '#lib/stats/model.ts';
	import { readNumber } from '#lib/number-text.ts';
	import { withShownUnits } from '#lib/units.ts';
	import { units } from '#lib/units-here.ts';
	import { showToast } from '#lib/toast.svelte.ts';

	let {
		measures,
		fields,
		suggestions
	}: {
		measures: CustomMeasure[];
		fields: { name: string; tasks: string[] }[];
		/** Other formulas for the same thing, by measure. */
		suggestions: Record<string, { name: string; formula: string }[]>;
	} = $props();

	const known = $derived(new Set(fields.map((f) => f.name.toLowerCase())));
	let open = $state<Record<string, boolean>>({});
	let problem = $state<Record<string, string>>({});
	/** One being made, kept here until it has a name and a formula that reads. */
	let fresh = $state<CustomMeasure | null>(null);
	const listed = $derived(measures.filter((m) => !m.off));
	const shown = $derived(fresh && !listed.some((m) => m.id === fresh!.id) ? [...listed, fresh] : listed);
	const combines = { sum: 'added up', max: 'the best one', avg: 'the average' } as const;
	/** A unit in words: "min/[Distance]" reads "min per the unit of Distance". */
	const unitSaid = (u: string) =>
		withShownUnits(u, units())
			.replace(/\/\[([^\]|]+)[^\]]*\]/g, ' per the unit of $1')
			.replace(/\[([^\]|]+)[^\]]*\]/g, 'the unit of $1');
	const words = (m: CustomMeasure) => `${m.formula || 'No formula yet'}${m.unit ? `, in ${unitSaid(m.unit)}` : ''}. ${m.per === 'set' ? `On each set, ${combines[m.combine]}.` : 'Once per log.'}`;
	function missing(m: CustomMeasure): string {
		const f = compile(m.formula);
		if (f instanceof FormulaError) return '';
		const gone = fieldsOf(f).filter((n) => !known.has(n.trim().toLowerCase()));
		// One of the fields in first() is enough, and the plain name leads them.
		if (!gone.length || (/first\(/.test(m.formula) && gone.length < fieldsOf(f).length)) return '';
		return `No Task has a field called ${gone.join(' or ')}. It counts nothing until one does.`;
	}

	async function put(m: CustomMeasure) {
		try {
			await statsOp({ op: 'measure.save', measure: m });
		} catch (e) {
			problem[m.id] = online() ? (e as Error).message : 'Not saved: ittracks can’t be reached, so the measure is as it was. Try again.';
			return false;
		}
		problem[m.id] = '';
		await refreshAll();
		return true;
	}
	async function change(m: CustomMeasure, values: Partial<CustomMeasure>) {
		const next = { ...$state.snapshot(m), ...values } as CustomMeasure;
		const isNew = fresh?.id === m.id;
		if (isNew) fresh = next;
		problem[m.id] = !next.name ? 'Not saved yet. Give it a name.' : !next.formula ? 'Not saved yet. Give it a formula.' : (formulaProblem(next.formula) ?? '');
		if (problem[m.id]) return;
		const before = $state.snapshot(m) as CustomMeasure;
		if (!(await put(next))) return;
		if (isNew) {
			fresh = null;
			retireHint('settings-measure-first');
		}
		showToast(isNew ? `Added ${next.name}. A Stats card can count by it now.` : `Changed ${next.name}.`, isNew ? async () => (await del(next.id)) !== null : () => put(before));
	}
	/** How many cards keep it, or null when it wasn't deleted. */
	async function del(id: string): Promise<number | null> {
		try {
			const r = await statsOp<{ used: number }>({ op: 'measure.delete', id });
			await refreshAll();
			return r.used;
		} catch {
			return null;
		}
	}
	async function remove(m: CustomMeasure) {
		if (fresh?.id === m.id) return void (fresh = null);
		const before = $state.snapshot(m) as CustomMeasure;
		const kept = await del(m.id);
		if (kept === null) return void (problem[m.id] = 'Not deleted: ittracks can’t be reached, so it is still on your list. Try again.');
		showToast(kept ? `${before.name} is off your list. ${kept === 1 ? '1 card that counts by it keeps it' : `${kept} cards that count by it keep it`}.` : `Deleted ${before.name}.`, () => put(before));
	}
	/** A new measure, open on its name. */
	async function add() {
		fresh ??= { id: newId(), name: '', formula: '', per: 'set', combine: 'sum', unit: '', read: 'shown' };
		open[fresh.id] = true;
		await tick();
		document.getElementById(`mn-${fresh?.id}`)?.focus();
	}
	/** Ready measures a new one can start from. */
	const starts = $derived(measureStarts(measures, fields.map((f) => f.name)).slice(0, 6));
	/** A field, in square brackets, where the cursor was in the formula; saved when it reads. */
	function insert(m: CustomMeasure, name: string) {
		const box = document.getElementById(`mf-${m.id}`) as HTMLTextAreaElement | null;
		if (!box) return;
		const at = box.selectionStart ?? box.value.length;
		const to = box.selectionEnd ?? at;
		const before = box.value.slice(0, at);
		const gap = before && !/[\s(]$/.test(before) ? ' ' : '';
		box.setRangeText(`${gap}[${name}]`, at, to, 'end');
		box.focus();
		void change(m, { formula: box.value.trim() });
	}
	/** Whole numbers from to, or none when both boxes are empty. */
	function aim(m: CustomMeasure, from: string, to: string) {
		const [a, b] = [from, to].map((t) => (t.trim() === '' ? null : readNumber(t)));
		if (a === null && b === null) return void change(m, { aim: undefined });
		if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b) || a > b) return void (problem[m.id] = 'Not saved yet. Worth aiming for needs a number in each box, the first not above the second.');
		void change(m, { aim: [a, b] });
	}
	const offList = $derived(measures.filter((m) => m.off));
</script>

<div class="se-sub">
	{#each shown as m (m.id)}
		<SaidLine id="m-{m.id}" label={m.name || 'New measure'} words={words(m)} bind:open={() => !!open[m.id], (v) => (open[m.id] = v)} problem={problem[m.id] || (m.formula ? (formulaProblem(m.formula) ?? '') : '')} onremove={() => remove(m)} removeLabel={fresh?.id === m.id ? 'Leave it' : `Delete ${m.name}`}>
			<div class="se-dates">
				<div class="field"><label class="label" for="mn-{m.id}">Name</label><input id="mn-{m.id}" value={m.name} maxlength="40" placeholder={ex('measure')} onchange={(e) => change(m, { name: e.currentTarget.value.trim() })} /></div>
				<div class="field"><label class="label" for="mu-{m.id}">Unit</label><input id="mu-{m.id}" value={m.unit} maxlength="240" placeholder={ex('unit', 'measure')} list="measure-units" onchange={(e) => change(m, { unit: e.currentTarget.value.trim() })} /></div>
			</div>
			<div class="field">
				<label class="label" for="mf-{m.id}">Formula</label>
				<textarea id="mf-{m.id}" rows="2" value={m.formula} maxlength="1000" placeholder={ex('formula')} spellcheck="false" autocomplete="off" onchange={(e) => change(m, { formula: e.currentTarget.value.trim() })}></textarea>
				{#if missing(m)}<p class="meta">{missing(m)}</p>{/if}
			</div>
			{#if fields.length}
				<div class="field">
					<span class="label" id="mfs-{m.id}">Your fields</span>
					<div class="chips" role="group" aria-labelledby="mfs-{m.id}">
						{#each fields as f (f.name)}<button type="button" title={f.tasks.join(', ')} aria-label="Put [{f.name}] in the formula" onmousedown={(e) => e.preventDefault()} onclick={() => insert(m, f.name)}>[{f.name}]</button>{/each}
					</div>
					<p class="field-hint meta">Press one to put it where the cursor is. Join them with + − * / and numbers.</p>
				</div>
			{:else}
				<p class="field-hint meta">No Task has a number field yet; a formula reads the fields Tasks log.</p>
			{/if}
			{#if fresh?.id === m.id && !m.formula && starts.length}
				<div class="field">
					<span class="label" id="mst-{m.id}">Start from</span>
					<div class="chips" role="group" aria-labelledby="mst-{m.id}">
						{#each starts as x (x.name)}<button type="button" aria-label="Start from {x.name}: {x.formula}" onclick={() => change(m, { ...x })}>{x.name}</button>{/each}
					</div>
				</div>
			{/if}
			{#if suggestions[m.id]}
				<div class="chips">
					{#each suggestions[m.id] as x (x.name)}<button type="button" class="toggle" aria-pressed={m.formula === x.formula} onclick={() => m.formula !== x.formula && change(m, { formula: x.formula })}>{x.name}</button>{/each}
				</div>
			{/if}
			<div class="se-dates">
				<div class="field">
					<label class="label" for="mp-{m.id}">Worked out</label>
					<select id="mp-{m.id}" value={m.per} onchange={(e) => change(m, { per: e.currentTarget.value as CustomMeasure['per'] })}><option value="set">On each set</option><option value="log">Once per log</option></select>
				</div>
				{#if m.per === 'set'}
					<div class="field">
						<label class="label" for="mc-{m.id}">Then</label>
						<select id="mc-{m.id}" value={m.combine} onchange={(e) => change(m, { combine: e.currentTarget.value as CustomMeasure['combine'] })}><option value="sum">Add the sets up</option><option value="max">Take the best set</option><option value="avg">Average the sets</option></select>
					</div>
				{/if}
			</div>
			<details class="disclosure">
				<summary class="meta"><span class="chev" aria-hidden="true">›</span>How it reads fields, and where it shows</summary>
				<div class="l-stack more">
					<div class="option-row">
						<label class="check"><input type="checkbox" class="pick" checked={m.read === 'shown'} aria-describedby="mr-{m.id}" onchange={(e) => change(m, { read: e.currentTarget.checked ? 'shown' : 'logged' })} /> Convert first</label>
						<p class="field-hint meta" id="mr-{m.id}">Fields are read in the unit their kind is shown in. Off: as they were logged.</p>
					</div>
					{#if m.per === 'set'}<label class="check"><input type="checkbox" class="pick" checked={!!m.sets} onchange={(e) => change(m, { sets: e.currentTarget.checked || undefined })} /> Only Tasks logged in sets</label>{/if}
					<div class="option-row">
						<label class="check"><input type="checkbox" class="pick" checked={m.kind === 'count'} aria-describedby="mk-{m.id}" onchange={(e) => change(m, { kind: e.currentTarget.checked ? 'count' : undefined })} /> Whole numbers</label>
						<p class="field-hint meta" id="mk-{m.id}">Shown without decimals, as a count of things.</p>
					</div>
					<label class="check"><input type="checkbox" class="pick" checked={!!m.weigh} onchange={(e) => change(m, { weigh: e.currentTarget.checked || undefined })} /> Split by a grouping, it counts by the level</label>
					<label class="check"><input type="checkbox" class="pick" checked={m.better === 'less'} onchange={(e) => change(m, { better: e.currentTarget.checked ? 'less' : undefined })} /> Less is better</label>
					<div class="se-dates">
						<div class="field">
							<label class="label" for="mo-{m.id}">On a new card</label>
							<p class="field-hint meta" id="moh-{m.id}">How a new Stats card puts its logs together; each card can change it.</p>
							<select id="mo-{m.id}" aria-describedby="moh-{m.id}" value={m.over ?? 'sum'} onchange={(e) => change(m, { over: e.currentTarget.value as OverTime })}>{#each Object.entries(OVER_TIME) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select>
						</div>
						<div class="field">
							<label class="label" for="ma-{m.id}">A card by itself</label>
							<p class="field-hint meta" id="mah-{m.id}">A card each Task with these fields gets on its Stats, without making one.</p>
							<select id="ma-{m.id}" aria-describedby="mah-{m.id}" value={m.auto ?? ''} onchange={(e) => change(m, { auto: (e.currentTarget.value || undefined) as CustomMeasure['auto'] })}><option value="">None</option><option value="session">For each log</option><option value="week">Per week</option><option value="split">By grouping, for all of a habit's Tasks</option></select>
						</div>
						<div class="field">
							<label class="label" for="mx-{m.id}">Among a Task's records as</label>
							<p class="field-hint meta" id="mxh-{m.id}">The words beside its best, such as “{ex('recordLine', m.id)}”. A field in square brackets shows that set’s value. Empty: not listed.</p>
							<input id="mx-{m.id}" aria-describedby="mxh-{m.id}" value={m.record ?? ''} maxlength="240" placeholder="Not listed" onchange={(e) => change(m, { record: e.currentTarget.value.trim() || undefined })} />
						</div>
					</div>
					{#if m.auto === 'split'}
						<div class="field">
							<span class="label" id="mw-{m.id}">Worth aiming for</span>
							<p class="field-hint meta" id="mwh-{m.id}">A band on the card by grouping, from the least to the most worth doing for each member. Empty: none.</p>
							<div class="l-cluster" role="group" aria-labelledby="mw-{m.id}" aria-describedby="mwh-{m.id}">
								<span class="meta">From</span><input id="mw1-{m.id}" class="num w-num" inputmode="decimal" aria-label="Worth aiming for, from" value={m.aim?.[0] ?? ''} onchange={(e) => aim(m, e.currentTarget.value, (document.getElementById(`mw2-${m.id}`) as HTMLInputElement).value)} />
								<span class="meta">to</span><input id="mw2-{m.id}" class="num w-num" inputmode="decimal" aria-label="Worth aiming for, to" value={m.aim?.[1] ?? ''} onchange={(e) => aim(m, (document.getElementById(`mw1-${m.id}`) as HTMLInputElement).value, e.currentTarget.value)} />
							</div>
						</div>
					{/if}
				</div>
			</details>
			<details class="disclosure">
				<summary class="meta"><span class="chev" aria-hidden="true">›</span>Functions, and fields in the unit</summary>
				<p class="meta">
					Numbers, <code>+ - * / ^</code>, parentheses, and {#each Object.entries(FUNCTIONS) as [k, v], i (k)}{i ? ', ' : ''}<code>{k}()</code> ({v.charAt(0).toLowerCase() + v.slice(1)}){/each}. A missing value or a division by zero gives no number for that log, never a made-up 0.
				</p>
				<p class="meta">In the unit, <code>{'{weight}'}</code> is the unit Weight is shown in, and <code>[Distance]</code> the unit of that field.</p>
			</details>
		</SaidLine>
	{/each}
</div>
{#if !fresh}<AddSlot label="Add a measure" onclick={add} />{/if}
{#if offList.length}
	<p class="meta muted">Off, kept for the cards that count by {offList.length === 1 ? 'it' : 'them'}: {#each offList as m, i (m.id)}{i ? ', ' : ''}{m.name} <button type="button" class="link" aria-label="Put {m.name} back on the list" onclick={async () => (await put({ ...$state.snapshot(m), off: undefined } as CustomMeasure)) && showToast(`${m.name} is on your list again.`, () => put($state.snapshot(m) as CustomMeasure))}>Put back</button>{/each}</p>
	{#each offList as m (m.id)}{#if problem[m.id]}<p class="error meta" role="alert">{m.name} is still off the list. {problem[m.id]}</p>{/if}{/each}
{/if}
<datalist id="measure-units">{#each units().names() as u (u)}<option value={u}></option>{/each}{#each units().kinds as k (k.id)}<option value={`{${k.id}}`}></option>{/each}</datalist>

<style>
	p {
		margin: 0;
	}
	.more {
		--gap: var(--space-inline);
		padding-block: var(--space-inline);
	}
</style>
