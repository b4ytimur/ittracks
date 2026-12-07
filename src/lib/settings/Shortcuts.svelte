<script lang="ts">
	// The habits in the app icon's menu, in its order: the grip moves one, Take out removes it, and Add a habit opens the
	// others while there is room; one is added only when it is pressed or picked with Enter, never as the arrows pass it.
	// Each change is said in the band with Undo. Only habits a quick link logs are offered: one to build that isn't a
	// group, and one to break, whose shortcut logs a slip. The page passes those, and every habit pinned already, so a
	// change here never drops one it doesn't offer (a habit's page or the assistant may have pinned it).
	// A pinned habit that is archived or deleted waits under the list, off the menu and holding no place: it comes back
	// with the habit, or Take out lets it go.
	import { refreshAll } from '$app/navigation';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { MAX_PINS } from './lines';

	type Habit = { id: string; name: string; direction?: string };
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
		onremove={(h) => set(list.filter((x) => x.id !== h.id).map((x) => x.id), `${h.name} left the app icon’s menu.`)}
		removeLabel="Take out"
	>
		{#snippet row(h)}<a class="name" href="/habits/{h.id}">{h.name}</a>{#if h.direction === 'break'}<p class="meta-line meta">A tap logs a slip.</p>{/if}{#if over.has(h.id)}<p class="meta-line meta">Not in the menu yet: it holds {MAX_PINS}. Take one out to make room.</p>{/if}{/snippet}
	</EditableList>
{/if}
{#each waiting as w (w.id)}
	<div class="act-row">
		<span class="status-text">{w.name} <span class="meta muted">· {w.deleted ? 'Deleted' : 'Archived'}, so it is off the menu and holds no place. It comes back when the habit does.</span></span>
		<button type="button" class="quiet" aria-label="Take out {w.name}" onclick={() => set(list.map((x) => x.id), `${w.name} left the app icon’s menu.`, w.id)}>Take out</button>
	</div>
{/each}
{#if full}
	<p class="meta">The menu holds {MAX_PINS}. Take one out to add another.</p>
{:else if others.length}
	<div class="l-cluster">
		<span class="pin-add"
			><MenuButton align="start" label="Add a habit to the app icon’s menu" menuLabel="Habits to add" items={others.map((h) => ({ label: h.name, onselect: () => void add(h.id) }))}
				>{#snippet trigger()}Add a habit{/snippet}</MenuButton
			></span
		>
		<span class="meta">{MAX_PINS - list.length} of {MAX_PINS} places left.</span>
	</div>
{:else if !habits.length}
	<p class="meta">Add a habit first; then it can be put here. A group can’t: it has nothing of its own to log.</p>
{/if}
<p class="meta muted">On a phone, add ittracks to the home screen first; on a computer, install it from the browser’s menu.</p>

<style>
	p {
		margin: 0;
	}
	/* The menu hangs from here. */
	.pin-add {
		position: relative;
	}
</style>
