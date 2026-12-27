<script lang="ts">
	// The habits in the app icon's menu, in its order: the grip moves one, Take out in its ⋯ removes it, and the Add a habit
	// slot at the end opens the others while there is room; one is added only when it is pressed or picked with Enter,
	// never as the arrows pass it.
	// Each change is said in the band with Undo. Only habits a quick link logs are offered: one to build that isn't a
	// group, and one to break, whose shortcut logs a slip or counts a resisted craving, as its ⋯ says. The page passes those, and every habit pinned already, so a
	// change here never drops one it doesn't offer (a habit's page or the assistant may have pinned it).
	// A pinned habit that is archived or deleted waits under the list, off the menu and holding no place: it comes back
	// with the habit, or Take out in its ⋯ lets it go.
	import { refreshAll } from '$app/navigation';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { keepFocus } from '#lib/ui/row-more.ts';
	import { keepRowFocus } from './row-acts';
	import { MAX_PINS } from './lines';

	type Habit = { id: string; name: string; iconTap?: 'slip' | 'resisted' };
	let {
		pinned,
		habits,
		waiting = [],
		problem = $bindable('')
	}: {
		pinned: string[];
		habits: Habit[];
		/** Pinned habits that are archived or deleted, in the menu's order. */
		waiting?: (Habit & { deleted: boolean })[];
		problem?: string;
	} = $props();

	const TAP = { slip: 'logs a slip', resisted: 'counts a resisted craving' };
	const other = (t: 'slip' | 'resisted') => (t === 'slip' ? 'resisted' : 'slip');

	let order = $state.raw<string[] | null>(null);
	/** The pinned habits that are still there; an archived one waits off the menu. */
	const list = $derived((order ?? pinned).flatMap((id) => habits.filter((h) => h.id === id)));
	const others = $derived(habits.filter((h) => !pinned.includes(h.id)));
	const full = $derived(list.length >= MAX_PINS);
	/** Back from the archive with the menu full: shown here, off the menu until there is room. */
	const over = $derived(new Set(list.slice(MAX_PINS).map((h) => h.id)));

	/** The menu as given, with the waiting ones kept unless one is taken out. */
	async function set(shown: string[], said: string, out?: string) {
		const ids = [...shown, ...waiting.filter((w) => w.id !== out).map((w) => w.id)];
		const r = await runAction<{ was: string }>('/settings?/pins', { ids: ids.join(',') });
		if (!r.ok) return void (problem = r.error ?? 'Not saved: ittracks can’t be reached, so the menu is as it was. Try again.');
		problem = '';
		showToast(said, undoWith('/settings?/pins', { ids: r.data!.was, restore: '1' }));
		await refreshAll();
	}
	async function add(id: string) {
		const h = habits.find((x) => x.id === id);
		if (!h || full) return;
		retireHint('settings-shortcuts');
		await set([...list.map((x) => x.id), id], `${h.name} is in the app icon’s menu, ${list.length + 1} of ${MAX_PINS}.`);
	}
	/** What a tap on a habit to break logs from now on. */
	async function tapLogs(h: Habit, iconTap: 'slip' | 'resisted') {
		const res = await fetch(`/api/habits/${h.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ set: {}, was: {}, iconTap }) }).catch(() => null);
		if (!res?.ok) return void (problem = `Not saved: ittracks can’t be reached, so a tap on ${h.name} logs what it did. Try again.`);
		problem = '';
		showToast(`A tap on ${h.name} ${TAP[iconTap]} now.`);
		await refreshAll();
	}
	async function move(ids: string[], said: string) {
		order = ids;
		await set(ids, said);
		order = null;
	}
</script>

{#if list.length}
	<EditableList
		items={list}
		key={(h) => h.id}
		label={(h) => h.name}
		rowCard
		density="compact"
		ariaLabel="App icon shortcuts"
		onmove={(_, ids, text) => (void move(ids, text), true)}
	>
		{#snippet actions(h)}<MenuButton class="quiet glyph" label="More for {h.name}" menuLabel={h.name} items={[...(h.iconTap ? [{ label: h.iconTap === 'slip' ? 'Count a resisted craving instead' : 'Log a slip instead', onselect: () => void keepFocus(() => tapLogs(h, other(h.iconTap!))) }] : []), { label: 'Take out', onselect: () => void keepFocus(() => set(list.filter((x) => x.id !== h.id).map((x) => x.id), `${h.name} left the app icon’s menu.`)) }]} />{/snippet}
		{#snippet row(h)}<a class="name" href="/habits/{h.id}">{h.name}</a>{#if h.iconTap}<p class="meta-line meta">A tap {TAP[h.iconTap]}.</p>{/if}{#if over.has(h.id)}<p class="meta-line meta">Not in the menu yet: it holds {MAX_PINS}. Take one out to make room.</p>{/if}{/snippet}
	</EditableList>
{/if}
{#each waiting as w (w.id)}
	<div class="act-row">
		<span class="status-text">{w.name} <span class="meta muted">· {w.deleted ? 'Deleted' : 'Archived'}, so it is off the menu and holds no place. It comes back when the habit does.</span></span>
		<span class="se-more"><MenuButton class="quiet glyph" label="More for {w.name}" menuLabel={w.name} items={[{ label: 'Take out', onselect: () => void keepRowFocus(() => set(list.map((x) => x.id), `${w.name} left the app icon’s menu.`, w.id)) }]} /></span>
	</div>
{/each}
{#if full}
	<p class="meta">The menu holds {MAX_PINS}. Take one out to add another.</p>
{:else if others.length}
	<div class="pin-add">
		<MenuButton class="ghost-slot se-add" align="start" label="Add a habit to the app icon’s menu" menuLabel="Habits to add" items={others.map((h) => ({ label: h.name, onselect: () => void add(h.id) }))}
			>{#snippet trigger()}<span aria-hidden="true">+</span><span>Add a habit</span>{/snippet}</MenuButton
		>
	</div>
	<p class="meta">{MAX_PINS - list.length} of {MAX_PINS} places left.</p>
{:else if !habits.length}
	<p class="meta">Add a habit first; then it can be put here. A group can’t: it has nothing of its own to log.</p>
{/if}
<p class="meta muted">On an Android phone, add ittracks to the home screen first; on a computer, install it from the browser’s menu. An iPhone has no such menu for web apps: put a Shortcut with a <a href="/settings#links">quick-log link</a> on its home screen.</p>

<style>
	p {
		margin: 0;
	}
	/* The menu hangs from here. */
	.pin-add {
		position: relative;
	}
</style>
