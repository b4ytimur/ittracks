<script lang="ts">
	// A Collection's page. A saved one is lines, like a Task's: each says what it means, opens where it stands and saves
	// by itself, with Undo in the band; Delete is in ⋯, with Undo too. A new one is the same parts with one Add, and a
	// refused add keeps everything typed.
	import { ex } from '#lib/turn.svelte.ts';
	import { onDestroy, untrack, type Snippet } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import type { ActionResult } from '$app/forms';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Hint from '#lib/ui/Hint.svelte';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { enhance } from '#lib/enhance.ts';
	import { dismiss, runAction, showError, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { caught, draftOf, found, hasRule, heldTasks, NAME_MAX, problemOf, ruleTag, tasksChange, type CollectionDraft } from './rules';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const ID = untrack(() => data.collection.id);
	const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
	/** What the page edits: what a refused add sent back, else the Collection as saved. */
	let f = $state<CollectionDraft>(untrack(() => (form && 'payload' in form && form.payload ? copy(form.payload as CollectionDraft) : draftOf(data.collection))));
	/** What the server has, for what changed and for Undo. */
	let base = $state.raw<CollectionDraft>(untrack(() => draftOf(data.collection)));
	let alive = true;
	onDestroy(() => (alive = false));

	const areaName = (id: string | null) => data.areas.find((a) => a.id === id)?.name;
	const parentName = (id: string | null) => data.parents.find((p) => p.id === id)?.name;
	const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
	const matches = $derived(caught(data.tasks, f.filter));
	/** Tags to offer: every tag a Task has, and any typed into the rule before a Task has it. */
	const ruleTags = $derived([...data.tags, ...f.filter.tags.filter((t) => !data.tags.some((x) => x.toLowerCase() === t.toLowerCase()))]);
	let typedTag = $state('');
	function addRuleTag() {
		const name = ruleTag(typedTag, data.tags, f.filter.tags);
		if (name) f.filter.tags = [...f.filter.tags, name];
		typedTag = '';
	}

	// Hand-picked: a search over names, tags and Areas, and ticks.
	let search = $state('');
	const listed = $derived(found(data.tasks, search, areaName));
	const shownIds = $derived(listed.map((t) => t.id));
	const allShownPicked = $derived(shownIds.length > 0 && shownIds.every((id) => f.taskIds.includes(id)));
	function tickShown() {
		f.taskIds = allShownPicked ? f.taskIds.filter((id) => !shownIds.includes(id)) : [...new Set([...f.taskIds, ...shownIds])];
	}
	/** Picked Tasks the page doesn't list, being archived: kept in it, and counted apart. */
	const keptAway = $derived(f.taskIds.filter((id) => !data.tasks.some((t) => t.id === id)).length);
	const pickedHere = $derived(f.taskIds.length - keptAway);
	const rowMeta = (t: (typeof data.tasks)[number]) => [areaName(t.areaId), ...t.tags.map((g) => g.name)].filter(Boolean).join(' · ');

	// A smart one with a rule has done what its hint asks.
	$effect(() => {
		if (f.smart && hasRule(f.filter)) untrack(() => retireHint('task-smart-rule'));
	});

	// ----- A saved Collection: lines that save themselves -----
	type Key = keyof CollectionDraft;
	const LINES: Record<string, { label: string; keys: Key[] }> = {
		name: { label: 'Name', keys: ['name'] },
		inside: { label: 'Inside', keys: ['parentId'] },
		tasks: { label: 'Its Tasks', keys: ['smart', 'filter', 'taskIds'] }
	};
	const ordered = (v: unknown) => JSON.stringify(v ?? null);
	const changed = (k: Key) => ordered(f[k]) !== ordered(base[k]);
	const pick = (d: CollectionDraft, keys: Key[]) => Object.fromEntries(keys.map((k) => [k, copy(d[k])])) as Partial<CollectionDraft>;
	/** What a line sends and what its Undo sends back, or null while nothing in it changed. Its Tasks go whole (tasksChange). */
	const changeOf = (id: string): { set: Partial<CollectionDraft>; was: Partial<CollectionDraft> } | null => {
		if (id === 'tasks') return tasksChange(f, base);
		const keys = LINES[id].keys.filter(changed);
		return keys.length ? { set: pick(f, keys), was: pick(base, keys) } : null;
	};
	const lineChanged = (id: string) => (id === 'tasks' ? ordered(heldTasks(f)) !== ordered(heldTasks(base)) : LINES[id].keys.some(changed));
	/** What keeps a line from saving now, said as what to do. */
	const waits = (id: string) => (id === 'name' ? (f.name.trim() ? (f.name.trim().length > NAME_MAX ? problemOf(f) : '') : 'Name the Collection first.') : id === 'tasks' && f.smart && !hasRule(f.filter) ? 'Pick a tag, an Area or a word first, so it has a rule.' : '');
	let opened = $state<Record<string, boolean>>({});
	let problems = $state<Record<string, string>>({});
	let saving = $state<Record<string, boolean>>({});
	const timers = new Map<string, ReturnType<typeof setTimeout>>();
	/** Each line's save under way, so a delete can wait for it. */
	const underway = new Map<string, Promise<unknown>>();
	const said = new Map<string, { entry: number; was: Partial<CollectionDraft> }>();

	async function send(set: Partial<CollectionDraft>, was: Partial<CollectionDraft>) {
		return runAction<{ collection: CollectionDraft }>(`/library/collections/${ID}?/patch`, { payload: JSON.stringify({ set, was }) });
	}
	async function saveLine(id: string) {
		clearTimeout(timers.get(id));
		timers.delete(id);
		if (!lineChanged(id) || waits(id)) return;
		// One request at a time for a line: a change made meanwhile goes once it is back.
		if (saving[id]) return void wait(id);
		const change = changeOf(id);
		if (!change) return;
		const { set, was } = change;
		saving[id] = true;
		const sending = send(set, was);
		underway.set(id, sending);
		const r = await sending;
		underway.delete(id);
		saving[id] = false;
		if (!r.ok || !r.data) return void (problems[id] = r.error ? `Not saved: ${r.error}` : 'Not saved: the app can’t be reached. It is tried again when you change something here.');
		problems[id] = '';
		base = { ...base, ...set };
		tell(id, was);
		if (lineChanged(id)) wait(id);
	}
	/** Say it in the band, once per line: a second change keeps the first one's way back. */
	function tell(id: string, was: Partial<CollectionDraft>) {
		const first = said.get(id);
		if (first) dismiss(first.entry);
		const back = { ...was, ...(first?.was ?? {}) };
		const name = f.name.trim() || base.name;
		const now = pick(base, Object.keys(back) as Key[]);
		const entry = showToast(id === 'name' ? `Renamed the Collection to ${name}.` : `Changed ${LINES[id].label.toLowerCase()} of ${name}.`, async () => {
			const r = await send(back, now);
			if (!r.ok || !r.data) return false;
			said.delete(id);
			if (alive) {
				f = { ...f, ...copy(back) };
				base = { ...base, ...back };
			}
		});
		said.set(id, { entry, was: back });
	}
	function wait(id: string) {
		clearTimeout(timers.get(id));
		timers.set(id, setTimeout(() => saveLine(id), 800));
	}
	$effect(() => {
		if (data.isNew) return;
		void ordered(f);
		untrack(() => Object.keys(LINES).filter(lineChanged).forEach(wait));
	});
	onDestroy(() => [...timers.keys()].forEach((id) => void saveLine(id)));
	/** Each line's change waiting to be saved is sent, and its answer waited for. */
	async function settle() {
		for (let i = 0; i < 3 && (timers.size || underway.size); i++) {
			await Promise.all(underway.values());
			await Promise.all([...timers.keys()].map((id) => saveLine(id)));
		}
	}

	const words = $derived({
		name: f.name.trim() || 'No name yet.',
		inside: data.hasChildren ? 'Top level: it holds Collections, so it stays there.' : f.parentId ? `Inside ${parentName(f.parentId) ?? 'another'}.` : 'Top level.',
		tasks: f.smart
			? hasRule(f.filter)
				? `Smart: ${[f.filter.tags.length ? `tagged ${f.filter.tags.join(' and ')}` : '', f.filter.areaId ? `in ${areaName(f.filter.areaId) ?? 'an Area'}` : '', f.filter.text.trim() ? `with “${f.filter.text.trim()}” in the name` : ''].filter(Boolean).join(', ')}. ${matches.length} ${matches.length === 1 ? 'Task matches' : 'Tasks match'}.`
				: 'Smart, with no rule yet.'
			: `Hand-picked: ${pickedHere} ${pickedHere === 1 ? 'Task' : 'Tasks'}.`
	} as Record<string, string>);

	/**
	 * Delete at once; Undo in the band puts it back with its Tasks and the Collections that were inside it. What is still
	 * being typed is sent first, so the Undo brings it back as it was left. A failure says so in the band, with Retry when
	 * no answer came.
	 */
	async function remove() {
		await settle();
		const name = base.name;
		const r = await runAction<{ deleted: unknown; children: string[] }>(`/library/collections/${ID}?/delete`, {});
		if (!r.ok || !r.data) return void showError(r.error ? `${name} is not deleted: ${r.error}` : `${name} is not deleted: the app can’t be reached. Try again.`, r.error ? undefined : remove);
		const payload = JSON.stringify(r.data);
		[...timers.values()].forEach(clearTimeout);
		timers.clear();
		// A Retry pressed in the band on another page deletes it there, and leaves that page where it is.
		if (alive) await goto('/library', { refreshAll: true });
		else await refreshAll();
		showToast(`Deleted the Collection ${name}. Its Tasks stay in the Library.`, undoWith(`/library/collections/${ID}?/restore`, { payload }));
	}

	// ----- A new Collection: one Add -----
	const blocked = $derived(problemOf(f));
	let tried = $state(false);
	const payload = $derived(JSON.stringify(f));
	async function added({ result, update }: { result: ActionResult; update: (o?: { reset?: boolean }) => Promise<void> }) {
		if (result.type !== 'redirect') return update({ reset: false });
		const id = new URL(result.location, location.origin).searchParams.get('collection');
		const name = f.name.trim();
		retireHint('task-collections');
		await goto(result.location, { refreshAll: true });
		if (id) showToast(`Added the Collection ${name}.`, undoWith(`/library/collections/${id}?/delete`, {}));
	}
</script>

<svelte:head><title>{data.isNew ? 'New collection' : base.name} · ittracks</title></svelte:head>

<TitleLine
	title={data.isNew ? 'New collection' : base.name}
	back={{ href: '/library', label: 'Library' }}
	hint={data.isNew ? 'A Collection holds Tasks you look for together. Deleting one never deletes its Tasks.' : words.tasks}
	more={data.isNew ? [] : [{ label: 'Show its Tasks', href: `/library?collection=${ID}` }, '-', { label: 'Delete', onselect: remove }]}
/>

{#snippet namePart()}
	<label class="label" for="c-name">Name</label>
	<input id="c-name" bind:value={f.name} maxlength={NAME_MAX} placeholder={ex('collection')} required />
{/snippet}

{#snippet insidePart()}
	{#if data.hasChildren}
		<p class="meta muted">It holds Collections, so it stays at the top level: Collections go one level deep.</p>
	{:else}
		<label
			>Inside <span class="meta">(one level deep)</span>
			<select value={f.parentId ?? ''} onchange={(e) => (f.parentId = e.currentTarget.value || null)}>
				<option value="">Nothing (top level)</option>
				{#each data.parents as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
			</select>
		</label>
	{/if}
{/snippet}

{#snippet tasksPart()}
	<Segmented
		label="How it picks its Tasks"
		options={[
			{ value: 'picked', label: 'Hand-picked' },
			{ value: 'smart', label: 'Smart' }
		]}
		bind:value={() => (f.smart ? 'smart' : 'picked'), (v) => (f.smart = v === 'smart')}
	/>
	<p class="meta muted">{f.smart ? 'Tasks that match every rule set here, kept up to date as Tasks change.' : 'The Tasks you tick; a new Task can join from its own page too.'}</p>
	{#if f.smart}
		<div>
			<span class="muted meta">Has every one of these tags</span>
			{#if ruleTags.length}
				<div class="chips" role="group" aria-label="Tags it needs">
					{#each ruleTags as t (t)}
						<button type="button" class="toggle" aria-pressed={f.filter.tags.some((x) => x.toLowerCase() === t.toLowerCase())} onclick={() => (f.filter.tags = f.filter.tags.some((x) => x.toLowerCase() === t.toLowerCase()) ? f.filter.tags.filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...f.filter.tags, t])}>{t}</button>
					{/each}
				</div>
			{:else}
				<p class="meta muted">No tags yet. A Task gets them on its page, under Tags; <a href="/settings#groupings">Settings › Groupings</a> holds them too. Or name one here.</p>
			{/if}
			<div class="l-cluster">
				<input
					class="w-text"
					bind:value={typedTag}
					list="c-all-tags"
					maxlength="40"
					placeholder={ex('member')}
					aria-label="Another tag for the rule"
					onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), addRuleTag())}
				/>
				<button type="button" onclick={addRuleTag}>Add tag</button>
			</div>
			<datalist id="c-all-tags">{#each data.tags as t (t)}<option value={t}></option>{/each}</datalist>
		</div>
		<label
			>In Area
			<select value={f.filter.areaId ?? ''} onchange={(e) => (f.filter.areaId = e.currentTarget.value || null)}>
				<option value="">Any</option>
				{#each data.areas as a (a.id)}<option value={a.id}>{a.icon} {a.name}</option>{/each}
			</select>
		</label>
		<label>Name contains <input bind:value={f.filter.text} maxlength="120" placeholder={ex('taskSearch')} /></label>
		<Hint id="task-smart-rule" when={!hasRule(f.filter)} />
		{#if hasRule(f.filter)}
			<p class="meta">
				{#if matches.length}
					{matches.length === 1 ? 'Matches 1 Task' : `Matches ${matches.length} Tasks`}:
					{#each matches as t, i (t.id)}{i ? ', ' : ''}<a href="/library/{t.id}">{t.name}</a>{/each}.
				{:else}
					No Task matches yet; one that gets these will show up here.
				{/if}
			</p>
		{/if}
	{:else}
		<div class="l-cluster">
			<input class="grow" type="search" bind:value={search} placeholder="Find Tasks by name, tag or Area" aria-label="Find Tasks by name, tag or Area" />
			{#if search.trim() && shownIds.length}<button type="button" onclick={tickShown}>{allShownPicked ? `Untick the ${shownIds.length} shown` : `Tick the ${shownIds.length} shown`}</button>{/if}
		</div>
		{#if data.tasks.length}
			<div class="picks">
				{#each listed as t (t.id)}
					<label style="color: var(--ink)"
						><input type="checkbox" checked={f.taskIds.includes(t.id)} onchange={() => (f.taskIds = toggle(f.taskIds, t.id))} /> {t.name}{#if rowMeta(t)}<span class="meta muted"> · {rowMeta(t)}</span>{/if}</label
					>
				{:else}
					<p class="meta muted">Nothing matches “{search.trim()}”.</p>
				{/each}
			</div>
		{:else}
			<p class="meta muted">The Library has no Tasks yet. <a href="/library/new">Make one</a>, and it can be ticked here.</p>
		{/if}
		<p class="muted meta">{pickedHere} picked{keptAway ? `, and ${keptAway} archived ${keptAway === 1 ? 'one' : 'ones'} kept in it` : ''}</p>
	{/if}
{/snippet}

{#snippet line(id: string, body: Snippet, lead = false)}
	<SaidLine
		{id}
		label={LINES[id].label}
		words={words[id]}
		{lead}
		bind:open={() => !!opened[id], (v) => (opened[id] = v)}
		saving={saving[id]}
		problem={problems[id] || (opened[id] && lineChanged(id) ? waits(id) : '')}
	>
		{@render body()}
	</SaidLine>
{/snippet}

{#if data.isNew}
	<form method="POST" action="?/save" class="stack" use:enhance={({ cancel }) => (blocked ? ((tried = true), cancel()) : added)}>
		<input type="hidden" name="payload" value={payload} />
		<div class="card l-stack">
			<div class="field">{@render namePart()}</div>
			{#if data.parents.length}{@render insidePart()}{/if}
			{@render tasksPart()}
		</div>
		{#if form?.error}<p class="error" role="alert">{form.error}</p>{:else if tried && blocked}<p class="error" role="alert">{blocked}</p>{/if}
		<div class="actions-bar l-stack">
			<div class="l-cluster">
				<button class="primary">Add collection</button>
				<a class="button" href="/library">Cancel</a>
			</div>
		</div>
	</form>
{:else}
	<div class="card su-lines">
		{@render line('name', namePart, true)}
		{#if data.parents.length || data.hasChildren}{@render line('inside', insidePart)}{/if}
		{@render line('tasks', tasksPart)}
	</div>
	<p class="muted meta">Deleting a Collection never deletes its Tasks.</p>
{/if}

<style>
	p {
		margin: 0;
	}
	.picks {
		max-height: 50vh;
		overflow: auto;
		border: 1px solid var(--line);
		border-radius: var(--radius-control);
		padding: var(--space-inline);
	}
	.picks label + label {
		margin-top: var(--space-inline);
	}
</style>
