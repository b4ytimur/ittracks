<script lang="ts">
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { MediaQuery, SvelteSet } from 'svelte/reactivity';
	import ViewSentence from '#lib/ViewSentence.svelte';
	import { libraryWords } from '#lib/view-words.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { backToMore, focusBox, keepFocus, pressedRow } from '#lib/ui/row-more.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import StatusTag from '#lib/ui/StatusTag.svelte';
	import AreaGroups from '#lib/ui/AreaGroups.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { goneAt } from '#lib/undelete.ts';
	import BulkBar from '#lib/bulk/BulkBar.svelte';
	import { unitOptions } from '#lib/bulk/catalog.ts';
	import { units } from '#lib/units-here.ts';
	import { groups as tagGroups } from '#lib/groupings-here.ts';
	import { groupBy, keepsEmptyAreas } from '#lib/views.ts';
	import { tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { exList } from '#lib/turn.svelte.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import { seenHints } from '#lib/hints-client.svelte.ts';
	import Tour from '#lib/ui/Tour.svelte';

	let { data } = $props();

	type Task = (typeof data.tasks)[number];
	/** The list as shown, changed at once by edits here and refreshed from the server after. */
	let tasks = $derived(data.tasks);
	/** The page's one second state: a tap ticks a Task instead of opening it, to change several together. Tasks have no order of their own, so no grips. */
	let selecting = $state(false);
	/** The Task whose name is a box now (its ⋯ › Rename). */
	let renaming = $state<string | null>(null);
	let renamingRow: Element | null = null;

	// Search, filters and sort are a view: remembered between visits and savable by name.
	let views = $state(untrack(() => data.views));
	let view = $state(
		untrack(() => {
			const v = data.initial;
			const c = page.url.searchParams.get('collection');
			return c ? { ...v, collection: c } : v;
		})
	);
	const areaId = $derived(view.areas[0] ?? null);
	const setArea = (id: string | null) => (view.areas = id ? [id] : []);

	const toggleTag = (t: string) => (view.tags = view.tags.includes(t) ? view.tags.filter((x) => x !== t) : [...view.tags, t]);

	const shown = $derived.by(() => {
		const inCollection = view.collection ? new Set(data.collections.find((c) => c.id === view.collection)?.taskIds ?? []) : null;
		const q = view.query.trim().toLowerCase();
		const list = tasks.filter(
			(t) =>
				(data.showArchived || !t.archived) &&
				(!q || t.name.toLowerCase().includes(q) || t.tags.some((g) => g.name.toLowerCase().includes(q))) &&
				view.tags.every((g) => t.tags.some((x) => x.name.toLowerCase() === g.toLowerCase())) &&
				(!areaId || t.areaId === areaId) &&
				(!inCollection || inCollection.has(t.id))
		);
		const by = {
			name: (a: (typeof list)[number], b: (typeof list)[number]) => a.name.localeCompare(b.name),
			recent: (a: (typeof list)[number], b: (typeof list)[number]) => b.createdAt - a.createdAt,
			used: (a: (typeof list)[number], b: (typeof list)[number]) => b.timesLogged - a.timesLogged || a.name.localeCompare(b.name),
			logged: (a: (typeof list)[number], b: (typeof list)[number]) =>
				(b.lastLogged ?? '').localeCompare(a.lastLogged ?? '') || a.name.localeCompare(b.name)
		}[view.sort as 'name' | 'recent' | 'used' | 'logged'] ?? ((a: (typeof list)[number], b: (typeof list)[number]) => a.name.localeCompare(b.name));
		return [...list].sort(by);
	});

	const byArea = $derived(view.group === 'area' && !areaId);
	/** Grouped by Area with nothing filtering, every Area shows, empty ones too, and New Area ends them. */
	const allAreas = $derived(keepsEmptyAreas(view));
	const groups = $derived(groupBy(shown, areaId ? 'none' : view.group, { areas: data.areas }, { keepEmpty: allAreas }));

	const topCollections = $derived(data.collections.filter((c) => !c.parentId));
	const childrenOf = (id: string) => data.collections.filter((c) => c.parentId === id);
	const area = (id: string | null) => data.areas.find((a) => a.id === id);
	const filtering = $derived(!!(view.query || view.tags.length || areaId || view.collection));
	const clear = () => (view = { ...view, query: '', tags: [], areas: [], collection: null });
	/** The Tasks the side column counts: the ones not archived. */
	const live = $derived(tasks.filter((t) => !t.archived));
	const liveIds = $derived(new Set(live.map((t) => t.id)));
	/** A Collection's count beside it: its Tasks that are not archived. */
	const countIn = (c: { taskIds: string[] }) => c.taskIds.filter((id) => liveIds.has(id)).length;
	/** The filter as a smart Collection's rules: tags, the Area and the search words. */
	const smartHref = $derived(
		`/library/collections/new?${new URLSearchParams({ ...(view.tags.length ? { tags: view.tags.join(',') } : {}), ...(areaId ? { area: areaId } : {}), ...(view.query.trim() ? { text: view.query.trim() } : {}) })}`
	);
	const ruled = $derived(!!(view.tags.length || areaId || view.query.trim()));
	const [like1, like2] = exList('task', 2).split(', ');
	const wide = new MediaQuery('min-width: 64rem');
	const sideSays = $derived([data.areas.length ? 'Areas' : '', 'Collections', data.tags.length ? 'Tags' : ''].filter(Boolean).join(', '));

	/** Select mode: tick Tasks, then change them together from the band. */
	let outcome = $state(new Map<string, { tag?: string; reason?: string }>());
	const selected = new SvelteSet<string>();
	/** The ticked Tasks and the Library Tasks inside them, at any depth. */
	function withInside(ids: string[]) {
		const out = new Set(ids);
		for (const id of out) for (const p of data.inside) if (p.taskId === id) out.add(p.childTaskId);
		return out;
	}
	/** The number fields in the ticked Tasks and the Tasks inside them, by name: what "Change a unit" can pick. */
	function fieldsIn(ids: string[]) {
		const picked = withInside(ids);
		const byName = new Map<string, { name: string; tasks: Set<string>; units: Set<string> }>();
		for (const f of data.numberFields) {
			if (!picked.has(f.taskId)) continue;
			const k = f.name.trim().toLowerCase();
			const g = byName.get(k) ?? byName.set(k, { name: f.name.trim(), tasks: new Set(), units: new Set() }).get(k)!;
			g.tasks.add(f.taskId);
			g.units.add(f.unit || 'no unit');
		}
		return [...byName.values()]
			// Fields with a unit first: those are the ones a unit change is for.
			.sort((a, b) => Number(a.units.has('no unit')) - Number(b.units.has('no unit')) || b.tasks.size - a.tasks.size || a.name.localeCompare(b.name))
			.map((g) => ({ value: g.name, label: `${g.name} · ${g.tasks.size} ${g.tasks.size === 1 ? 'Task' : 'Tasks'} · ${[...g.units].join(', ')}` }));
	}
	const sources = (ids: string[]) => ({ fields: fieldsIn(ids), units: unitOptions(units().names()) });

	const patch = (id: string, change: Partial<Task>) => (tasks = tasks.map((x) => (x.id === id ? { ...x, ...change } : x)));
	async function rename(t: Task, name: string) {
		const before = t.name;
		patch(t.id, { name });
		const r = await runAction('/library?/rename', { id: t.id, name });
		if (!r.ok) {
			patch(t.id, { name: before });
			return showToast(r.error ? `${before} is not renamed: ${r.error}.` : `${before} is not renamed: the app can’t be reached. Try again.`);
		}
		showToast(`Renamed to “${name}”.`, undoWith('/library?/rename', { id: t.id, name: before }));
	}
	/** Archive, Unarchive or Put back (a deleted one), from the Task's ⋯: at once, with Undo in the band. An archived Task leaves the list unless it shows the archived, and the focus goes to the next row (keepFocus). */
	async function archive(t: Task) {
		const to = !t.archived;
		const { deleteAfter } = t;
		// Put back, for a deleted one: brought back, it isn't about to go any more.
		patch(t.id, { archived: to, deleteAfter: null });
		const r = await runAction(to ? '/library?/archive' : '/library?/unarchive', { id: t.id });
		if (!r.ok) {
			patch(t.id, { archived: !to, deleteAfter });
			return showToast(r.error ? `${t.name} is not changed: ${r.error}.` : `${t.name} is not changed: the app can’t be reached. Try again.`);
		}
		if (to) showToast(`Archived ${t.name}. Its logs are kept.`, undoWith('/library?/unarchive', { id: t.id }));
		// Undo puts a deleted one back to deleted, not just archived.
		else showToast(`${t.name} is back.`, deleteAfter ? undoWith(`/library/${t.id}?/delete`, {}) : undoWith('/library?/archive', { id: t.id }));
	}
	/** A copy beside it, with its name box open to rename it at once; Undo takes the copy away. */
	async function duplicate(t: Task) {
		const r = await runAction<{ id: string; name: string }>('/library?/duplicate', { id: t.id });
		if (!r.ok || !r.data) return showToast(r.error ? `${t.name} is not copied: ${r.error}.` : `${t.name} is not copied: the app can’t be reached. Try again.`);
		const { id, name } = r.data;
		await refreshAll();
		showToast(`Made ${name}.`, async () => {
			const back = await runAction('/library?/delete', { id });
			if (!back.ok) return false;
			await refreshAll();
		});
		await tick();
		renamingRow = document.querySelector(`li[data-key="${CSS.escape(id)}"]`);
		renaming = id;
		void focusBox(renamingRow);
	}
	/** Delete with its logs, at once; Undo in the band puts it back. The row leaves first, as with Archive, so the focus goes to the next row (keepFocus); it comes back if the delete fails. */
	async function remove(t: Task) {
		patch(t.id, { archived: true, deleteAfter: Date.now() + 24 * 60 * 60_000 });
		const r = await runAction<{ deleted: { archived: boolean } }>('/library?/delete', { id: t.id });
		if (!r.ok || !r.data) {
			patch(t.id, { archived: t.archived, deleteAfter: t.deleteAfter });
			return showToast(r.error ? `${t.name} is not deleted: ${r.error}.` : `${t.name} is not deleted: the app can’t be reached. Try again.`);
		}
		const { archived } = r.data.deleted;
		showToast(`Deleted ${t.name} with its logs.`, async () => {
			const back = await fetch('/api/undelete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'task', id: t.id, archived }) }).catch(() => null);
			if (!back?.ok) return back?.status === 404 ? `${t.name} is gone for good.` : `${t.name} is not back: the app can’t be reached. Try again.`;
			await refreshAll();
		});
	}
	const metaOf = (t: Task) =>
		t.deleteAfter
			? `Deleted. It goes for good with its logs on ${goneAt(t.deleteAfter)}.`
			: [view.group === 'area' || areaId ? '' : area(t.areaId)?.name, t.usedIn.length ? `In ${t.usedIn.join(', ')}` : ''].filter(Boolean).join(' · ');
</script>

<svelte:head><title>Library · ittracks</title></svelte:head>

<TitleLine
	title="Library"
	hint="{shown.length} {shown.length === 1 ? 'Task' : 'Tasks'}"
	add={{ label: 'New task', href: `/library/new${areaId ? `?area=${areaId}` : view.collection ? `?collection=${view.collection}` : ''}` }}
	more={[
		{ label: data.showArchived ? 'Hide archived' : 'Show archived', href: data.showArchived ? '/library' : '/library?archived' },
		...(view.collection ? [{ label: `Change ${data.collections.find((c) => c.id === view.collection)?.name ?? 'this Collection'}`, href: `/library/collections/${view.collection}` }] : []),
		{ label: 'New collection', href: '/library/collections/new' },
		...(ruled ? [{ label: 'Save this filter as a smart Collection', href: smartHref }] : [])
	]}
	state={{ label: 'Select', pressed: selecting, onchange: (on) => (selecting = on), hint: 'Tick Tasks to change them together.' }}
/>

<div class="search page-wide" role="search">
	<label class="vh" for="li-q">Search Tasks and tags</label>
	<input id="li-q" type="search" bind:value={view.query} placeholder="Search Tasks and tags" autocomplete="off" />
	{#if view.query}<button type="button" class="quiet glyph search-clear focus-inset" aria-label="Clear search" onclick={() => ((view.query = ''), document.getElementById('li-q')?.focus())}>×</button>{/if}
</div>

<ViewSentence page="library" bind:views bind:current={view} words={libraryWords(view, { areas: data.areas.length > 0 })} />
<Tour id="task-library-tour" when={!selecting} />
{#if !wide.current}<details class="disclosure side-fold"><summary class="meta"><span class="chev" aria-hidden="true">›</span>{sideSays}</summary><div>{@render side()}</div></details>{/if}

<!-- The side column, beside the list from 64rem and folded under the sentence on a phone (TS.15). -->
{#snippet side()}
	{#if data.areas.length}
		<GroupHeading title="Areas" />
		<div class="side-card side-list" role="group" aria-label="Areas">
			<button type="button" class="side-row" aria-pressed={!areaId} onclick={() => setArea(null)}>Every Area<span class="num">{live.length}</span></button>
			{#each data.areas as a (a.id)}
				<button type="button" class="side-row" aria-pressed={areaId === a.id} onclick={() => setArea(areaId === a.id ? null : a.id)}>{a.name}<span class="num">{live.filter((t) => t.areaId === a.id).length}</span></button>
			{/each}
		</div>
	{/if}
	<GroupHeading title="Collections" />
	{#if data.collections.length}
		<div class="side-card side-list" role="group" aria-label="Collections">
			<button type="button" class="side-row" aria-pressed={!view.collection} onclick={() => (view.collection = null)}>Every Task<span class="num">{live.length}</span></button>
			{#each topCollections as c (c.id)}
				<button type="button" class="side-row" aria-pressed={view.collection === c.id} onclick={() => (view.collection = view.collection === c.id ? null : c.id)}>{c.name}<span class="num">{countIn(c)}</span></button>
				{#each childrenOf(c.id) as k (k.id)}
					<button type="button" class="side-row" aria-pressed={view.collection === k.id} onclick={() => (view.collection = view.collection === k.id ? null : k.id)}>{c.name} › {k.name}<span class="num">{countIn(k)}</span></button>
				{/each}
			{/each}
		</div>
	{:else}
		<Hint id="task-collections" when={live.length >= 3 && seenHints().includes('task-library-tour')} />
	{/if}
	<div class="side-foot">
		{#if view.collection}<a class="quiet" href="/library/collections/{view.collection}">Change this Collection</a>{/if}
		<a class="quiet" href="/library/collections/new">+ Collection</a>
	</div>
	{#if data.tags.length}
		<GroupHeading title="Tags" />
		<div class="chips" role="group" aria-label="Filter by tags (all must match)">
			{#each data.tags as t (t)}
				<button type="button" class="toggle" aria-pressed={view.tags.includes(t)} onclick={() => toggleTag(t)}>{t}</button>
			{/each}
		</div>
	{/if}
{/snippet}

<div class="page-cols">
	<div class="page-main">
		{#if data.tasks.length === 0}
			<EmptyState text={`Your Library holds the Tasks you build habits from, like “${like1}” or “${like2}”. Add your first one with New task, or add a ready-made habit and its Tasks come with it.`} />
			<a href="/gallery">Browse ready-made habits</a>
		{:else if shown.length === 0}
			<EmptyState kind="filtered" text="Nothing matches." onclear={filtering ? clear : undefined} />
		{/if}

		{#if selecting}
			<BulkBar kind="task" {selected} bind:outcome visible={shown.map((t) => t.id)} today={data.today} {sources} />
		{/if}

		<AreaGroups {groups} areas={data.areas} {byArea} {selecting} {allAreas} slotOpen={selecting}>
			{#snippet group(g)}
			<EditableList
				items={g.items}
				key={(t) => t.id}
				label={(t) => t.name}
				{selecting}
				{selected}
				rowCard
				slotOpen={byArea}
				href={(t) => `/library/${t.id}`}
				ariaLabel={g.label || 'Tasks'}
			>
				{#snippet row(t)}
					{@const o = outcome.get(t.id)}
					{#if renaming === t.id}<span class="name"
							><InlineText value={t.name} bind:open={() => renaming === t.id, (v) => !v && ((renaming = null), backToMore(renamingRow))} label="Name of {t.name}" maxlength={120} onsave={(v) => rename(t, v)} /></span
						>
					{:else if selecting}<span class="name">{t.name}</span>
					{:else}<a class="name" href="/library/{t.id}">{t.name}</a>{/if}
					{#if o?.tag}<span class="tags"><span class="tag pending"><span aria-hidden="true">→</span> {o.tag}</span></span>
					{:else if t.archived}<span class="tags"><StatusTag status="archived" /></span>
					{:else if !t.usedIn.length && !t.timesLogged}<span class="tags"><StatusTag status="unused" /></span>{/if}
					{#if o?.reason || metaOf(t)}<p class="meta-line label">{o?.reason ?? metaOf(t)}</p>{/if}
				{/snippet}
				{#snippet lines(t)}
					{#if t.tags.length}
						<span class="row-line tags">{#each t.tags as tg (tg.name)}<span class="tag">{tg.name}: {tagGroups().levelName(tg.name, tg.level)}</span>{/each}</span>
					{/if}
				{/snippet}
				{#snippet actions(t)}
					<span class="more"
						><MenuButton
							class="quiet glyph"
							label="More on {t.name}"
							items={[
								{ label: 'Rename', onselect: () => ((renamingRow = pressedRow()), (renaming = t.id), focusBox(renamingRow)) },
								{ label: 'Duplicate', onselect: () => duplicate(t) },
								'-',
								{ label: t.deleteAfter ? 'Put back' : t.archived ? 'Unarchive' : 'Archive', onselect: () => keepFocus(() => archive(t)) },
								...(t.deleteAfter ? [] : [{ label: 'Delete', onselect: () => keepFocus(() => remove(t)) }])
							]}
						/></span
					>
				{/snippet}
			</EditableList>
			{/snippet}
		</AreaGroups>
	</div>
	{#if wide.current}<aside class="page-side" aria-label="Around your Library">{@render side()}</aside>{/if}
</div>

<style>
	/* A row's ⋯: its glyph ends on the verb edge, and its wrapper is the menu's anchor, so the menu hangs 4px under the
	   button on a row of any height (a row with a line under its meta has a taller verb slot). */
	.more {
		position: relative;
		display: flex;
		margin-inline-end: calc(-1 * var(--space-tight));
	}
</style>
