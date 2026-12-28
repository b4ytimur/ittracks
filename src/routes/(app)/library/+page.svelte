<script lang="ts">
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { readPhone, wideQuery } from '#lib/wide.ts';
	import ViewSentence from '#lib/ViewSentence.svelte';
	import { libraryWords, sentence } from '#lib/view-words.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import PagePair from '#lib/ui/PagePair.svelte';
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
	import { STARTERS, fromTemplate, groupBy, keepsEmptyAreas, sameState, type ViewState } from '#lib/views.ts';
	import { whenShown } from '#lib/private/client.svelte.ts';
	import { tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { exList } from '#lib/turn.svelte.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import { hintNow, type HintId } from '#lib/hints.ts';
	import { seenHints } from '#lib/hints-client.svelte.ts';
	import Tour from '#lib/ui/Tour.svelte';

	let { data } = $props();

	type Task = (typeof data.tasks)[number];
	/** The list as shown, changed at once by edits here and refreshed from the server after. */
	let tasks = $derived(data.tasks);
	/** The page's one second state: a tap ticks a Task instead of opening it, to change several together. Tasks have no order of their own, so no grips. */
	let selecting = $state(false);
	/** A phone's other one: each row's ⋯ (Rename, Duplicate, Archive, Delete) and the Areas' grips, which a wider screen has in place. */
	let arranging = $state(false);
	/** The Task whose name is a box now (its ⋯ › Rename). */
	let renaming = $state<string | null>(null);
	let renamingRow: Element | null = null;

	// Search, filters and sort are a view: remembered between visits and savable by name.
	let views = $state(untrack(() => data.views));
	const opening = () => {
		const v = data.initial;
		const c = page.url.searchParams.get('collection');
		return c ? { ...v, collection: c } : v;
	};
	let view = $state(untrack(opening));
	let sentenceBar = $state<ReturnType<typeof ViewSentence>>();
	whenShown(() => {
		if (sentenceBar) return sentenceBar.shownAgain(data.views);
		views = data.views;
		view = opening();
	});
	/** The one Area the list is kept to, when it is kept to one: a new Task starts in it, and a smart Collection can keep to it. */
	const oneArea = $derived(view.areas.length === 1 && view.areas[0] !== '' ? view.areas[0] : null);
	/** A Collection by name, as the side column says it: one inside another reads "Parent › Child". */
	const collectionName = (c: { name: string; parentId: string | null }) => {
		const parent = c.parentId ? data.collections.find((x) => x.id === c.parentId) : undefined;
		return parent ? `${parent.name} › ${c.name}` : c.name;
	};
	const topCollections = $derived(data.collections.filter((c) => !c.parentId));
	const childrenOf = (id: string) => data.collections.filter((c) => c.parentId === id);
	const phone = readPhone();
	/** The Tasks the side column counts, and a phone's words: the ones not archived. */
	const live = $derived(tasks.filter((t) => !t.archived));
	const liveIds = $derived(new Set(live.map((t) => t.id)));
	/** A Collection's count beside it: its Tasks that are not archived. */
	const countIn = (c: { taskIds: string[] }) => c.taskIds.filter((id) => liveIds.has(id)).length;
	/** What the side column holds, for a phone's words: it has no such column. */
	const column = $derived({
		tags: data.tags,
		count: (kind: 'area' | 'collection' | 'tag', id: string) =>
			kind === 'area'
				? live.filter((t) => t.areaId === id).length
				: kind === 'collection'
					? countIn(data.collections.find((c) => c.id === id) ?? { taskIds: [] })
					: live.filter((t) => t.tags.some((x) => x.name.toLowerCase() === id.toLowerCase())).length
	});
	const wordsCtx = $derived({ areas: data.areas.length > 0, areaList: data.areas, collections: topCollections.flatMap((c) => [c, ...childrenOf(c.id)]).map((c) => ({ id: c.id, name: collectionName(c) })), archived: true, ...(phone.current ? { column } : {}) });
	const words = $derived(libraryWords(view, wordsCtx));
	/** What the list shows after a change, in the sentence's words: what the band says. */
	const saidOf = (next: ViewState) => `now shows ${libraryWords(next, wordsCtx)[0].shown}`;
	/**
	 * A change to the view from the side column or the ⋯: said in the band with Undo and Keep as new view, as the
	 * sentence's words are. Pressing what is on already changes nothing, so the band says nothing.
	 */
	function setView(next: ViewState, called: string) {
		if (sameState(next, view)) return;
		if (sentenceBar) sentenceBar.change(next, saidOf(next), called);
		else view = next;
	}
	/** Every Area, or one Area on or off among those on, as the sentence's list of Areas does. */
	function sideArea(id: string | null) {
		const a = id ? area(id) : undefined;
		setView({ ...view, areas: a ? (view.areas.includes(a.id) ? view.areas.filter((x) => x !== a.id) : [...view.areas, a.id]) : [] }, a?.name ?? 'Every Area');
	}
	function sideCollection(id: string | null) {
		const c = id ? data.collections.find((x) => x.id === id) : undefined;
		// A view kept from it is called by the Collection's own name: "Parent › Child" runs past what a view's name holds.
		setView({ ...view, collection: c && view.collection !== c.id ? c.id : null }, c?.name ?? 'Every Task');
	}
	const toggleTag = (t: string) => setView({ ...view, tags: view.tags.includes(t) ? view.tags.filter((x) => x !== t) : [...view.tags, t] }, t);

	const shown = $derived.by(() => {
		const inCollection = view.collection ? new Set(data.collections.find((c) => c.id === view.collection)?.taskIds ?? []) : null;
		const q = view.query.trim().toLowerCase();
		const list = tasks.filter(
			(t) =>
				(view.archived || !t.archived) &&
				(!q || t.name.toLowerCase().includes(q) || t.tags.some((g) => g.name.toLowerCase().includes(q))) &&
				view.tags.every((g) => t.tags.some((x) => x.name.toLowerCase() === g.toLowerCase())) &&
				// Each Area on is kept, and '' keeps the Tasks without one, as on Habits and Today.
				(!view.areas.length || view.areas.includes(t.areaId ?? '')) &&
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

	/** Kept to one Area, grouping by Area would make one group: the list stands alone then. */
	const byArea = $derived(view.group === 'area' && view.areas.length !== 1);
	/** Grouped by Area with nothing filtering, every Area shows, empty ones too, and New Area ends them. */
	const allAreas = $derived(keepsEmptyAreas(view));
	const groups = $derived(groupBy(shown, byArea ? 'area' : 'none', { areas: data.areas }, { keepEmpty: allAreas }));

	const area = (id: string | null) => data.areas.find((a) => a.id === id);
	const filtering = $derived(!!(view.query.trim() || view.tags.length || view.areas.length || view.collection));
	const clear = () => setView({ ...view, query: '', tags: [], areas: [], collection: null }, 'Every Task');
	/** The filter as a smart Collection's rules: tags, the Area and the search words. */
	const smartHref = $derived(
		`/library/collections/new?${new URLSearchParams({ ...(view.tags.length ? { tags: view.tags.join(',') } : {}), ...(oneArea ? { area: oneArea } : {}), ...(view.query.trim() ? { text: view.query.trim() } : {}) })}`
	);
	/** A smart Collection keeps to one Area at most: kept to several, or to Tasks without one, the filter isn't one it can save. */
	const ruled = $derived(!!(view.tags.length || oneArea || view.query.trim()) && (!view.areas.length || !!oneArea));
	const [like1, like2] = exList('task', 2).split(', ');
	const starters = STARTERS('library');
	// One at a time, under the sentence once the Library's tour is done with: its words, then a view of its own.
	const hintIds = $derived<HintId[]>(['views-sentence', ...(views.saved.some((s) => s.page === 'library') ? [] : ['views-keep' as const])]);
	const toured = $derived(seenHints().includes('task-library-tour'));
	// The server draws what this browser said last time (#lib/wide.ts); in the browser the screen itself answers.
	// svelte-ignore state_referenced_locally
	const wide = wideQuery(data.wide);
	/** A phone's list as it stands, not being arranged: a name and its lines a row, in one card an Area (day-list.css). */
	const still = $derived(phone.current && !arranging);
	const select = $derived({ label: 'Select', pressed: selecting, onchange: (on: boolean) => (selecting = on), hint: 'Tick Tasks to change them together.' });
	const states = $derived(phone.current ? [select, { label: 'Arrange', pressed: arranging, onchange: (on: boolean) => (arranging = on), hint: '⋯ renames, copies or archives a Task; drag ⠿ to move an Area.' }] : select);
	/** A phone says what the list leaves out beside its count, as its sentence is in the ⋯; the search box says its words itself. */
	const narrowed = $derived(view.tags.length > 0 || view.areas.length > 0 || !!view.collection || view.archived);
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
			.map((g) => ({ value: g.name, label: `${g.name} · ${g.tasks.size} ${g.tasks.size === 1 ? 'Task' : 'Tasks'} · ${[...g.units].join(', ')}`, units: [...g.units] }));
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
	/** A Task's tags with their levels in one line of words, as a phone's row says them: "Chest: high, triceps: medium". */
	const tagLine = (t: Task) => ((s) => s.charAt(0).toUpperCase() + s.slice(1))(t.tags.map((x) => `${x.name}: ${tagGroups().levelName(x.name, x.level)}`).join(', '));
	const metaOf = (t: Task) =>
		t.deleteAfter
			? `Deleted. It goes for good with its logs on ${goneAt(t.deleteAfter)}.`
			: [view.group === 'area' || oneArea ? '' : area(t.areaId)?.name, t.usedIn.length ? `In ${t.usedIn.join(', ')}` : ''].filter(Boolean).join(' · ');
</script>

<svelte:head><title>Library · ittracks</title></svelte:head>

<TitleLine
	title="Library"
	hint={`${shown.length} ${shown.length === 1 ? 'Task' : 'Tasks'}${phone.current && narrowed ? ` · ${words[0].shown}` : ''}`}
	add={{ label: 'New task', href: `/library/new${oneArea ? `?area=${oneArea}` : view.collection ? `?collection=${view.collection}` : ''}` }}
	more={[
		...(phone.current ? [{ label: 'Areas', href: '/settings?g=track#areas' }] : []),
		{ label: view.archived ? 'Hide archived' : 'Show archived', onselect: () => setView({ ...view, archived: !view.archived }, view.archived ? 'Without archived' : 'With archived') },
		...(view.collection ? [{ label: `Change ${data.collections.find((c) => c.id === view.collection)?.name ?? 'this Collection'}`, href: `/library/collections/${view.collection}` }] : []),
		{ label: 'New collection', href: '/library/collections/new' },
		...(ruled ? [{ label: 'Save this filter as a smart Collection', href: smartHref }] : [])
	]}
	view={sentenceOf}
	state={states}
/>
<PagePair at="/library" />

<div class="search page-wide" role="search">
	<label class="vh" for="li-q">Search Tasks and tags</label>
	<input id="li-q" type="search" bind:value={view.query} placeholder="Search Tasks and tags" autocomplete="off" />
	{#if view.query}<button type="button" class="quiet glyph search-clear focus-inset" aria-label="Clear search" onclick={() => ((view.query = ''), document.getElementById('li-q')?.focus())}>×</button>{/if}
</div>

{#snippet sentenceOf()}
<ViewSentence
	bind:this={sentenceBar}
	page="library"
	bind:views
	bind:current={view}
	{words}
	{starters}
	reset={fromTemplate(views.template).defaults.library}
	say={(s) => sentence(libraryWords(s, wordsCtx))}
/>
{/snippet}
{#if phone.current}<Hint id="phone-view" when={!selecting && !arranging && tasks.length > 0} />{/if}
{#if !phone.current}
{@render sentenceOf()}
<!-- One Notice under the sentence: the Library's tour the first time, then the sentence's hints, one at a time. -->
<Tour id="task-library-tour" when={!selecting} />
<Hint id={hintIds} when={!selecting && toured} />
{#if !wide.current}<details class="disclosure side-fold"><summary class="meta"><span class="chev" aria-hidden="true">›</span>{sideSays}</summary><div>{@render side()}</div></details>{/if}
{/if}

<!-- The side column, beside the list from 64rem and folded under the sentence on a phone (TS.15). -->
{#snippet side()}
	{#if data.areas.length}
		<GroupHeading title="Areas" />
		<div class="side-card side-list" role="group" aria-label="Areas">
			<button type="button" class="side-row" aria-pressed={!view.areas.length} onclick={() => sideArea(null)}>Every Area<span class="num">{live.length}</span></button>
			{#each data.areas as a (a.id)}
				<button type="button" class="side-row" aria-pressed={view.areas.includes(a.id)} onclick={() => sideArea(a.id)}>{a.name}<span class="num">{live.filter((t) => t.areaId === a.id).length}</span></button>
			{/each}
		</div>
		<div class="side-foot"><a class="quiet" href="/settings?g=track#areas">Change Areas</a></div>
	{/if}
	<GroupHeading title="Collections" />
	{#if data.collections.length}
		<div class="side-card side-list" role="group" aria-label="Collections">
			<button type="button" class="side-row" aria-pressed={!view.collection} onclick={() => sideCollection(null)}>Every Task<span class="num">{live.length}</span></button>
			{#each topCollections as c (c.id)}
				<button type="button" class="side-row" aria-pressed={view.collection === c.id} onclick={() => sideCollection(c.id)}>{c.name}<span class="num">{countIn(c)}</span></button>
				{#each childrenOf(c.id) as k (k.id)}
					<button type="button" class="side-row" aria-pressed={view.collection === k.id} onclick={() => sideCollection(k.id)}>{c.name} › {k.name}<span class="num">{countIn(k)}</span></button>
				{/each}
			{/each}
		</div>
	{:else}
		<!-- Not beside the sentence's first hint: this one waits until the sentence's words are known. -->
		<Hint id="task-collections" when={live.length >= 3 && toured && hintNow(seenHints(), ['views-sentence']) === null} />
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
		{#if tasks.length === 0}
			<EmptyState text={`Your Library holds the Tasks you build habits from, like “${like1}” or “${like2}”. Add your first one with New task, or add a ready-made habit and its Tasks come with it.`} />
			<a href="/gallery">Browse ready-made habits</a>
		{:else if shown.length === 0 && filtering}
			<EmptyState kind="filtered" text="No Task shows for “{words[0].shown}”." onclear={clear} />
		{:else if shown.length === 0}
			<!-- Every Task is archived: the way to see them is the sentence's "and the archived". -->
			<EmptyState kind="filtered" text="Every Task is archived." clearLabel="Show the archived" onclear={() => setView({ ...view, archived: true }, 'With archived')} />
		{/if}

		{#if selecting}
			<BulkBar kind="task" {selected} bind:outcome visible={shown.map((t) => t.id)} today={data.today} {sources} />
		{/if}

		<AreaGroups {groups} areas={data.areas} {byArea} {selecting} {still} {allAreas} slotOpen={selecting}>
			{#snippet group(g)}
			{#snippet rows()}
			<EditableList
				items={g.items}
				key={(t) => t.id}
				label={(t) => t.name}
				{selecting}
				{selected}
				rowCard
				slotOpen={byArea && !still}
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
					{#if phone.current && t.tags.length}<p class="meta-line label">{tagLine(t)}</p>{/if}
				{/snippet}
				{#snippet lines(t)}
					{#if t.tags.length && !phone.current}
						<span class="row-line tags">{#each t.tags as tg (tg.name)}<span class="tag">{tg.name}: {tagGroups().levelName(tg.name, tg.level)}</span>{/each}</span>
					{/if}
				{/snippet}
				{#snippet actions(t)}
					{#if !still}<span class="more"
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
					>{/if}
				{/snippet}
			</EditableList>
			{/snippet}
			{#if phone.current && g.items.length}<div class="card day-list">{@render rows()}</div>{:else}{@render rows()}{/if}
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
