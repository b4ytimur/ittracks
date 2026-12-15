<script lang="ts">
	// Your kinds of units, each a line inside the line. What you type is saved as you leave it; what
	// can't be saved stays in its box, and the line says why. A unit's ⋯ counts the others in it or removes it, its other
	// words are under each kind, and what is off the list, kept for the fields that use it, can be put back. The slots at
	// the ends add a unit and a kind.
	import { exList } from '#lib/turn.svelte.ts';
	import { tick, untrack } from 'svelte';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import AddSlot from './AddSlot.svelte';
	import { keepRowFocus } from './row-acts';
	import { kindsProblem, TIME, unitTable, unitWord, type Unit, type UnitKind } from '#lib/units.ts';

	let {
		kinds,
		used,
		problem = $bindable(''),
		onsave
	}: {
		kinds: UnitKind[];
		/** How many fields are written in each unit, by its word. */
		used: Record<string, number>;
		problem?: string;
		onsave: (kinds: UnitKind[], said: string, renames: Record<string, string>) => void;
	} = $props();

	const copy = (ks: UnitKind[]) => JSON.parse(JSON.stringify(ks)) as UnitKind[];
	let rows = $state<UnitKind[]>(untrack(() => copy(kinds)));
	let seen = untrack(() => JSON.stringify(kinds));
	$effect(() => {
		const now = JSON.stringify(kinds);
		if (now === seen) return;
		seen = now;
		untrack(() => {
			rows = copy(kinds);
			problem = '';
		});
	});
	let open = $state<Record<string, boolean>>({});

	const FIXED = ['s', 'min', 'h'];
	const table = $derived(unitTable(kinds));
	/** Fields that use this unit, by its name or another word for it. */
	const uses = (x: Unit) => Object.entries(used).reduce((n, [w, c]) => n + (table.find(w)?.id === x.id ? c : 0), 0);
	const keepers = (n: number, what: string) => (n === 1 ? `1 field that uses ${what} keeps ${what === 'it' ? 'it' : 'its own'}.` : `${n} fields that use ${what} keep ${what === 'it' ? 'it' : 'theirs'}.`);
	const baseOf = (k: UnitKind) => k.units.find((x) => x.per === 1) ?? k.units[0];
	const shownUnits = (k: UnitKind) => k.units.filter((x) => !x.off);
	/** How many of the base one unit is; empty for a new unit not said yet (per 0, never saved that way). */
	const worth = (k: UnitKind, x: Unit) => (x.per > 0 ? String(Number((x.per / baseOf(k).per).toPrecision(8))) : '');
	const read = (t: string) => Number(t.trim().replace(',', '.'));
	const words = (k: UnitKind) => `${shownUnits(k).map((x) => x.name || 'a new unit').join(', ')}.${k.id === TIME ? '' : ` Shown in ${k.shown || 'nothing yet'}.`}`;

	/** One that is on the list again: without its `off`, as it is stored. */
	const on = <T extends { off?: boolean }>(x: T): T => {
		const { off: _, ...rest } = x;
		return rest as T;
	};
	/** A kind that is half made, said as what it still needs; '' when none is. */
	const halfMade = (ks: UnitKind[]) => {
		const k = ks.find((y) => !y.off && (!y.name.trim() || !y.units.some((x) => x.name.trim())) && (y.name.trim() || y.units.some((x) => x.name.trim())));
		if (k) return k.name.trim() ? `Not saved yet. Give ${k.name.trim()} a unit.` : 'Not saved yet. Give the new kind a name.';
		// A new unit waits for how many of the base it is, so no field ever counts it as one.
		for (const y of ks) {
			const x = y.units.find((z) => z.name.trim() && !(z.per > 0));
			if (x) return `Not saved yet. Say how many ${baseOf(y).name} one ${x.name.trim()} is.`;
		}
		return '';
	};
	function save(next: UnitKind[], said: string, renames: Record<string, string> = {}, gone = '') {
		rows = next;
		// Half-made ones stay here until they have their names, and the line says what each still needs.
		const whole = next
			.filter((k) => k.name.trim() && k.units.some((x) => x.name.trim() && x.per > 0))
			.map((k) => ({ ...k, name: k.name.trim(), units: k.units.filter((x) => x.name.trim() && x.per > 0) }));
		const lost = kinds.find((k) => k.id !== gone && !whole.some((w) => w.id === k.id));
		const wrong = lost ? `Not saved. ${lost.name} needs a name.` : kindsProblem(whole);
		problem = wrong || halfMade(next);
		if (wrong || JSON.stringify(whole) === JSON.stringify(kinds)) return;
		onsave(whole, said, renames);
	}
	const edit = (kind: string, f: (k: UnitKind) => UnitKind) => rows.map((k) => (k.id === kind ? f($state.snapshot(k) as UnitKind) : ($state.snapshot(k) as UnitKind)));
	const editUnit = (kind: string, id: string, v: Partial<Unit>) => edit(kind, (k) => ({ ...k, units: k.units.map((x) => (x.id === id ? { ...x, ...v } : x)) }));

	function rename(k: UnitKind, x: Unit, name: string) {
		const was = kinds.find((y) => y.id === k.id)?.units.find((y) => y.id === x.id)?.name;
		if (!name && was) return void (problem = `Not saved. ${was} needs a name; Remove in its ⋯ takes it off the list.`);
		// Its old name still means it, for anything written that way.
		const also = was && unitWord(was) !== unitWord(name) ? [...x.also.filter((w) => unitWord(w) !== unitWord(name)), was] : x.also;
		const next = edit(k.id, (y) => ({ ...y, shown: !y.shown || unitWord(y.shown) === unitWord(was) ? name : y.shown, units: y.units.map((z) => (z.id === x.id ? { ...z, name, also } : z)) }));
		save(next, was ? `Renamed ${was} to ${name}.` : `Added ${name}.`, was ? { [was]: name } : {});
	}
	function setWorth(k: UnitKind, x: Unit, t: string, box: HTMLInputElement) {
		const v = read(t);
		if (!(v > 0)) {
			box.value = worth(k, x);
			return void (problem = `Not saved. One ${x.name || 'unit'} is more than nothing.`);
		}
		const said = x.per > 0 ? `One ${x.name} is ${v} ${baseOf(k).name} now.` : `Added ${x.name}: one is ${v} ${baseOf(k).name}.`;
		save(editUnit(k.id, x.id, { per: v * baseOf(k).per }), x.name.trim() ? said : `One new unit is ${v} ${baseOf(k).name}. Give it a name.`);
	}
	function setStep(k: UnitKind, x: Unit, t: string, box: HTMLInputElement) {
		const v = read(t);
		if (!(v > 0)) {
			box.value = String(x.step);
			return void (problem = 'Not saved. A step is more than nothing.');
		}
		save(editUnit(k.id, x.id, { step: v }), `${x.name} goes up by ${v}.`);
	}
	function remove(k: UnitKind, x: Unit) {
		const n = uses(x);
		const units = n ? k.units.map((y) => (y.id === x.id ? { ...y, off: true } : y)) : k.units.filter((y) => y.id !== x.id);
		const left = units.filter((y) => !y.off);
		const next = edit(k.id, (y) => ({ ...y, units, shown: unitWord(y.shown) === unitWord(x.name) ? (left[0]?.name ?? y.shown) : y.shown }));
		save(next, n ? `${x.name} is off your list. ${keepers(n, 'it')}` : `Removed ${x.name || 'a unit'}.`);
	}
	function removeKind(k: UnitKind) {
		const n = k.units.reduce((a, x) => a + uses(x), 0);
		save(n ? edit(k.id, (y) => ({ ...y, off: true })) : rows.filter((y) => y.id !== k.id).map((y) => $state.snapshot(y) as UnitKind), `Deleted ${k.name || 'a kind'}.${n ? ` ${keepers(n, 'its units')}` : ''}`, {}, k.id);
	}
	/** Why a unit's other word wasn't saved, said under its own box rather than at the end of the line. */
	let wordProblem = $state<{ unit: string; text: string } | null>(null);
	/** Another word for a unit, such as kilos for kg: anything written that way is in it. Saved on Enter or as the box is left. */
	function addWord(k: UnitKind, x: Unit, box: HTMLInputElement) {
		const w = box.value.trim();
		if (!w) return;
		const other = table.find(w);
		if (other && other.id !== x.id) return void (wordProblem = { unit: x.id, text: `Not saved. “${w}” means ${other.name} already.` });
		if (x.also.length >= 20) return void (wordProblem = { unit: x.id, text: `Not saved. ${x.name} has 20 other words, the most it can have.` });
		wordProblem = null;
		box.value = '';
		if (unitWord(w) === unitWord(x.name) || x.also.some((y) => unitWord(y) === unitWord(w))) return;
		save(editUnit(k.id, x.id, { also: [...x.also, w] }), `“${w}” means ${x.name} now.`);
	}
	const dropWord = (k: UnitKind, x: Unit, w: string) => save(editUnit(k.id, x.id, { also: x.also.filter((y) => y !== w) }), `“${w}” no longer means ${x.name}.`);
	/** The others are counted in this one now; every unit is worth what it was. */
	const makeBase = (k: UnitKind, x: Unit) => save(edit(k.id, (y) => ({ ...y, units: y.units.map((z) => ({ ...z, per: Number((z.per / x.per).toPrecision(12)) })) })), `The others in ${k.name} are counted in ${x.name} now.`);
	const putBack = (k: UnitKind, x: Unit) => save(edit(k.id, (y) => ({ ...y, units: y.units.map((z) => (z.id === x.id ? on(z) : z)) })), `${x.name} is on your list again.`);
	const putKindBack = (k: UnitKind) => save(edit(k.id, (y) => on(y)), `${k.name} is on your list again.`);
	const offUnits = (k: UnitKind) => k.units.filter((x) => x.off && x.name);
	// A second unit's worth is asked, not taken as 1: per 0 until it is said. The new row's name box takes the focus.
	async function addUnit(k: UnitKind) {
		const id = crypto.randomUUID();
		rows = edit(k.id, (y) => ({ ...y, units: [...y.units, { id, name: '', per: y.units.some((x) => x.name.trim()) ? 0 : 1, step: 1, also: [] }] }));
		await tick();
		document.querySelector<HTMLInputElement>(`input[data-unit="${id}"]`)?.focus();
	}
	async function addKind() {
		const id = crypto.randomUUID();
		rows = [...rows, { id, name: '', shown: '', units: [{ id: crypto.randomUUID(), name: '', per: 1, step: 1, also: [] }] }];
		open[id] = true;
		await tick();
		document.getElementById(`kn-${id}`)?.focus();
	}
	/** A unit's acts, in its ⋯: count the others in it, and take it away. None for a fixed one or the base with a name. */
	const actsOf = (k: UnitKind, x: Unit, fixed: boolean) => [
		...(shownUnits(k).length > 1 && x.name && x.id !== baseOf(k).id ? [{ label: `Count the others in ${x.name}`, onselect: () => makeBase(k, x) }] : []),
		...(!fixed && (x.id !== baseOf(k).id || !x.name) ? [{ label: 'Remove', onselect: () => void keepRowFocus(() => remove(k, x)) }] : [])
	];
</script>

<div class="se-sub">
	{#each rows.filter((k) => !k.off) as k (k.id)}
		<SaidLine id="kind-{k.id}" label={k.name || 'New kind'} words={words(k)} bind:open={() => !!open[k.id], (v) => (open[k.id] = v)} onremove={k.id === TIME ? undefined : () => removeKind(k)} removeLabel="Delete {k.name || 'it'}">
			<div class="field"><label class="label" for="kn-{k.id}">Name</label><input id="kn-{k.id}" value={k.name} maxlength="30" placeholder="{exList('unitKind')}…" onchange={(e) => save(edit(k.id, (y) => ({ ...y, name: e.currentTarget.value.trim() })), kinds.some((y) => y.id === k.id) ? `Renamed ${k.name} to ${e.currentTarget.value.trim()}.` : `Added ${e.currentTarget.value.trim()}.`)} /></div>
			{#if k.id !== TIME && shownUnits(k).filter((x) => x.name).length > 1}
				<div class="field">
					<span class="label" id="shown-{k.id}">Shown in</span>
					<div class="chips" role="radiogroup" aria-labelledby="shown-{k.id}">
						{#each shownUnits(k).filter((x) => x.name) as x (x.id)}<label class="toggle"><input type="radio" class="vh" name="shown-{k.id}" checked={unitWord(k.shown) === unitWord(x.name)} onchange={() => save(edit(k.id, (y) => ({ ...y, shown: x.name })), `${k.name} is shown in ${x.name}.`)} />{x.name}</label>{/each}
					</div>
				</div>
			{/if}
			<div class="l-stack" style="--gap: var(--space-inline)">
				{#if shownUnits(k).length > 1}<p class="field-hint meta">= is how many {baseOf(k).name || 'of the first unit'} one is. ± is what + and − add when you log in it.</p>
				{:else}<p class="field-hint meta">± is what + and − add when you log in it. Add a second unit and the two convert.</p>{/if}
				{#each shownUnits(k) as x (x.id)}
					{@const base = baseOf(k)}
					{@const fixed = k.id === TIME && FIXED.includes(x.name)}
					{@const acts = actsOf(k, x, fixed)}
					<div class="se-unit">
						{#if fixed}<span class="fixed">{x.name}</span><span class="meta muted se-eq">the clocks need it</span>
						{:else}
							<input value={x.name} data-unit={x.id} maxlength="20" placeholder={shownUnits(k).some((y) => y.name) ? `Another unit of ${k.name || 'this kind'}` : `${exList('unitOwn', 2, k.id)}…`} aria-label="Name of {x.name ? `the unit ${x.name}` : 'the new unit'}" onchange={(e) => rename(k, x, e.currentTarget.value.trim())} />
							{#if x.id === base.id}<span class="meta muted se-eq">{shownUnits(k).length > 1 ? 'the others are counted in it' : 'one of its kind'}</span>
							{:else}
								<span class="se-eq" aria-hidden="true">=</span><input class="num se-to" inputmode="decimal" value={worth(k, x)} aria-label="One {x.name || 'new unit'} is this many {base.name}" onchange={(e) => setWorth(k, x, e.currentTarget.value, e.currentTarget)} /><span class="meta muted">{base.name}</span>
							{/if}
						{/if}
						<label class="step meta">± <input class="num" inputmode="decimal" value={x.step} aria-label="Step of {x.name || 'the new unit'} on the log" onchange={(e) => setStep(k, x, e.currentTarget.value, e.currentTarget)} /></label>
						<!-- A row with no acts keeps the ⋯'s column, so the ± boxes stand in one column. -->
						<span class="se-more">{#if acts.length}<MenuButton class="quiet glyph" label="More for {x.name || 'the new unit'}" menuLabel={x.name || 'The new unit'} items={acts} />{/if}</span>
					</div>
				{/each}
				<AddSlot label="Add a unit" onclick={() => addUnit(k)} />
			</div>
			{#if offUnits(k).length}
				<p class="meta muted">Off, kept for the fields that use {offUnits(k).length === 1 ? 'it' : 'them'}: {#each offUnits(k) as x, i (x.id)}{i ? ', ' : ''}{x.name} <button type="button" class="link" onclick={() => putBack(k, x)} aria-label="Put {x.name} back on the list">Put back</button>{/each}</p>
			{/if}
			{#if shownUnits(k).some((x) => x.name)}
				<details class="disclosure">
					<summary class="meta"><span class="chev" aria-hidden="true">›</span>Other words for {shownUnits(k).length > 1 ? 'these units' : 'this unit'}</summary>
					<div class="l-stack words">
						{#each shownUnits(k).filter((x) => x.name) as x (x.id)}
							<div class="field">
								<span class="label" id="aw-{x.id}">{x.name} is also written as</span>
								<div class="chips" role="group" aria-labelledby="aw-{x.id}">
									{#each x.also as w (w)}<button type="button" aria-label="Take “{w}” off {x.name}" onclick={() => dropWord(k, x, w)}>{w} <span aria-hidden="true">×</span></button>{/each}
									<form class="l-cluster" onsubmit={(e) => (e.preventDefault(), addWord(k, x, e.currentTarget.querySelector('input')!))}>
										<input
											class="w-num"
											maxlength="20"
											aria-label="Another word for {x.name}"
											placeholder="+ Word"
											aria-invalid={wordProblem?.unit === x.id ? 'true' : undefined}
											aria-describedby={wordProblem?.unit === x.id ? `awp-${x.id}` : undefined}
											oninput={() => wordProblem?.unit === x.id && (wordProblem = null)}
											onchange={(e) => addWord(k, x, e.currentTarget)}
										/>
									</form>
								</div>
								{#if wordProblem?.unit === x.id}<p class="error meta" id="awp-{x.id}" role="alert">{wordProblem.text}</p>{/if}
							</div>
						{/each}
					</div>
				</details>
			{/if}
		</SaidLine>
	{/each}
</div>
<AddSlot label="Add a kind" onclick={addKind} />
{#if rows.some((k) => k.off)}
	<p class="meta muted">Off, kept for the fields that use them: {#each rows.filter((k) => k.off) as k, i (k.id)}{i ? ', ' : ''}{k.name} <button type="button" class="link" onclick={() => putKindBack(k)} aria-label="Put {k.name} back on the list">Put back</button>{/each}</p>
{/if}

<style>
	.fixed {
		flex: 1 1 8rem;
	}
	.step {
		display: inline-flex;
		align-items: center;
		gap: var(--space-tight);
		margin: 0;
	}
	.step input {
		width: 4rem;
	}
	p {
		margin: 0;
	}
	.words {
		--gap: var(--space-inline);
		padding-block: var(--space-inline);
	}
</style>
