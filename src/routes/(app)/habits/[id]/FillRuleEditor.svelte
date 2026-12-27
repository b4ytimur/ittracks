<script lang="ts">
	// Edits a Fill rule: Tags a Task must have, must not have, and should preferably have. It says how many Library
	// Tasks the rule matches as it stands, so a rule that matches none is seen before a day comes up empty.
	import { groups } from '#lib/groupings-here.ts';
	import { matches } from '#lib/engine/fill.ts';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import { readPhone } from '#lib/wide.ts';

	interface Rule {
		must: Record<string, number>;
		mustNot: Record<string, number>;
		prefer: string[];
	}
	let {
		rule = $bindable(),
		tags,
		tasks = []
	}: {
		rule: Rule;
		tags: string[];
		/** The Library's Tasks, each with its tags and their levels. */
		tasks?: { tags: Record<string, number> }[];
	} = $props();

	const phone = readPhone();

	const matching = $derived(tasks.filter((t) => matches(rule, t.tags, (tag, level) => groups().rank(tag, level))).length);
	const narrowed = $derived(Object.keys(rule.must).length + Object.keys(rule.mustNot).length > 0);

	let mustTag = $state('');
	let mustLevel = $state<number | null>(null);
	let notTag = $state('');
	let notLevel = $state<number | null>(null);
	let preferTag = $state('');

	/** A tag's levels, weakest first; the one a Task already has stays even when it is off the list. */
	const levelsOf = (tag: string) => groups().of(tag).levels.filter((l) => !l.off).reverse();
	const strongest = (tag: string, level: number) => groups().rank(tag, level) >= groups().of(tag).levels.length;
	const middle = (tag: string) => levelsOf(tag)[Math.floor(levelsOf(tag).length / 2)]?.id ?? 1;
	const name = (tag: string, level: number) => groups().levelName(tag, level);
	const must = $derived(levelsOf(mustTag).some((l) => l.id === mustLevel) ? mustLevel! : middle(mustTag));
	const not = $derived(levelsOf(notTag).slice(0, -1).some((l) => l.id === notLevel) ? notLevel! : 0);

	function addMust() {
		if (mustTag) rule.must[mustTag] = must;
		mustTag = '';
	}
	function addNot() {
		if (notTag) rule.mustNot[notTag] = not;
		notTag = '';
	}
	function addPrefer() {
		if (preferTag && !rule.prefer.includes(preferTag)) rule.prefer.push(preferTag);
		preferTag = '';
	}
	function remove(map: Record<string, number>, key: string) {
		delete map[key];
	}
</script>

<!-- On a phone a tag is a line of its own: how much of it, and its ✕; picking another adds its line. -->
{#snippet lines(name: string, map: Record<string, number>, levels: (tag: string) => { id: number; name: string }[], first: (tag: string) => number)}
	<SheetPart {name}>
		{#each Object.entries(map) as [t, lvl] (t)}
			<div class="part-line">
				<label>{t} <select value={lvl} onchange={(e) => (map[t] = Number(e.currentTarget.value))}>{#each levels(t) as l (l.id)}<option value={l.id}>{l.name}</option>{/each}</select></label>
				{@render away(t, () => remove(map, t))}
			</div>
		{/each}
		{@render another(name, Object.keys(map), (t) => (map[t] = first(t)))}
	</SheetPart>
{/snippet}
{#snippet away(t: string, onclick: () => void)}
	<button type="button" class="icon-button" aria-label="Remove {t}" {onclick}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
{/snippet}
{#snippet another(name: string, had: string[], onadd: (tag: string) => void)}
	<label class="part-add"
		><select
			aria-label="{name}: add a tag"
			value=""
			onchange={(e) => {
				if (e.currentTarget.value) onadd(e.currentTarget.value);
				e.currentTarget.value = '';
			}}
		>
			<option value="">+ Add a tag</option>
			{#each tags.filter((t) => !had.includes(t)) as t (t)}<option value={t}>{t}</option>{/each}
		</select></label
	>
{/snippet}

<div class="stack">
	<p class="muted" class:meta={phone.current} style="margin: 0">
		Picks a Task from your Library each time. You can reroll or swap it on the day.
	</p>
	{#if tags.length === 0}
		<p class="muted">Add tags to your Tasks in the <a href="/library">Library</a> to use auto-filled Slots.</p>
	{:else}
		<p class="meta" aria-live="polite">
			{#if !tasks.length}Your Library has no Tasks yet.
			{:else if !narrowed}Any of the {tasks.length} Tasks in your Library can be picked. Add a Must have to narrow it.
			{:else if matching === 0}No Task in your Library matches yet: take a tag out of Must have or Must not have.
			{:else}{matching === 1 ? 'One Task' : `${matching} Tasks`} in your Library {matching === 1 ? 'matches' : 'match'}; one is picked each time.{/if}
		</p>
		{#if phone.current}
			{@render lines('Must have', rule.must, (t) => levelsOf(t).map((l, i, all) => ({ id: l.id, name: i === all.length - 1 ? l.name : `at least ${l.name}` })), middle)}
			{@render lines('Must not have', rule.mustNot, (t) => [{ id: 0, name: 'not at all' }, ...levelsOf(t).slice(0, -1).map((l) => ({ id: l.id, name: `at most ${l.name}` }))], () => 0)}
			<SheetPart name="Prefer">
				{#each rule.prefer as t, i (t)}<div class="part-line"><span>{t}</span>{@render away(t, () => rule.prefer.splice(i, 1))}</div>{/each}
				{@render another('Prefer', rule.prefer, (t) => rule.prefer.push(t))}
			</SheetPart>
		{:else}
		<div>
			<strong>Must have</strong>
			<div class="chips">
				{#each Object.entries(rule.must) as [t, lvl] (t)}
					<button type="button" onclick={() => remove(rule.must, t)} aria-label="Remove {t}"
						>{t} {strongest(t, lvl) ? name(t, lvl) : `at least ${name(t, lvl)}`} ✕</button
					>
				{/each}
			</div>
			<div class="row" style="margin-top: var(--space-inline)">
				<select class="grow" bind:value={mustTag} aria-label="Tag">
					<option value="">Choose a tag</option>
					{#each tags as t (t)}<option value={t}>{t}</option>{/each}
				</select>
				<select bind:value={() => must, (v) => (mustLevel = v)} aria-label="Minimum level" style="width: auto">
					{#each levelsOf(mustTag) as l, i (l.id)}<option value={l.id}>{i === levelsOf(mustTag).length - 1 ? l.name : `at least ${l.name}`}</option>{/each}
				</select>
				<button type="button" onclick={addMust}>Add</button>
			</div>
		</div>

		<div>
			<strong>Must not have</strong>
			<div class="chips">
				{#each Object.entries(rule.mustNot) as [t, lvl] (t)}
					<button type="button" onclick={() => remove(rule.mustNot, t)} aria-label="Remove {t}"
						>{t} {lvl === 0 ? 'not at all' : `at most ${name(t, lvl)}`} ✕</button
					>
				{/each}
			</div>
			<div class="row" style="margin-top: var(--space-inline)">
				<select class="grow" bind:value={notTag} aria-label="Tag">
					<option value="">Choose a tag</option>
					{#each tags as t (t)}<option value={t}>{t}</option>{/each}
				</select>
				<select bind:value={() => not, (v) => (notLevel = v)} aria-label="Maximum level" style="width: auto">
					<option value={0}>not at all</option>
					{#each levelsOf(notTag).slice(0, -1) as l (l.id)}<option value={l.id}>at most {l.name}</option>{/each}
				</select>
				<button type="button" onclick={addNot}>Add</button>
			</div>
		</div>

		<div>
			<strong>Prefer</strong>
			<div class="chips">
				{#each rule.prefer as t, i (t)}
					<button type="button" onclick={() => rule.prefer.splice(i, 1)} aria-label="Remove {t}"
						>{t} ✕</button
					>
				{/each}
			</div>
			<div class="row" style="margin-top: var(--space-inline)">
				<select class="grow" bind:value={preferTag} aria-label="Tag">
					<option value="">Choose a tag</option>
					{#each tags as t (t)}<option value={t}>{t}</option>{/each}
				</select>
				<button type="button" onclick={addPrefer}>Add</button>
			</div>
		</div>
		{/if}
	{/if}
</div>
