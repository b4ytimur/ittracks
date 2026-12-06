<script lang="ts">
	// The habits in the app icon's menu, in its order: the grip moves one, Take out removes it, and Add a habit opens the
	// others while there is room; one is added only when it is pressed or picked with Enter, never as the arrows pass it.
	// Each change is said in the band with Undo. Only habits a quick log logs are offered: the page passes those.
	import { refreshAll } from '$app/navigation';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { MAX_PINS } from './lines';

	type Habit = { id: string; name: string };
	let { pinned, habits, problem = $bindable('') }: { pinned: string[]; habits: Habit[]; problem?: string } = $props();

	let order = $state.raw<string[] | null>(null);
	/** The pinned habits that are still there; an archived one waits off the menu. */
	const list = $derived((order ?? pinned).flatMap((id) => habits.filter((h) => h.id === id)));
	const others = $derived(habits.filter((h) => !pinned.includes(h.id)));
	const full = $derived(list.length >= MAX_PINS);

	async function set(ids: string[], said: string) {
		const r = await runAction<{ was: string }>('/settings?/pins', { ids: ids.join(',') });
		if (!r.ok) return void (problem = r.error ?? 'Not saved: ittracks can’t be reached, so the menu is as it was. Try again.');
		problem = '';
		showToast(said, undoWith('/settings?/pins', { ids: r.data!.was }));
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
		{#snippet row(h)}<a class="name" href="/habits/{h.id}">{h.name}</a>{/snippet}
	</EditableList>
{/if}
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
	<p class="meta">Add a habit to build first; then it can be put here. A habit you break and a group have no quick log to open.</p>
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
