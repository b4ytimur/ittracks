<script lang="ts">
	// Which hand-picked Collections a Task is in: each as a chip (a Collection inside another as Parent › Child), and
	// + New Collection at the end, so the first one is made where it is needed. Smart ones fill themselves from their
	// rules, so they are named, not chosen. A new one is made at once, chosen, and said in the band with Undo. As the box
	// closes, focus goes to the chip it chose, or back to + New Collection, never to the page.
	import { tick } from 'svelte';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import SheetTicks from '#lib/ui/SheetTicks.svelte';

	type C = { id: string; name: string; parentId: string | null; smart: boolean };
	let {
		collections,
		value = $bindable(),
		rows = false,
		onadd
	}: {
		collections: C[];
		value: string[];
		/** In a phone's sheet: a row for each, with a ✓ on every one it is in, in place of the chips. */
		rows?: boolean;
		onadd?: (c: C) => void;
	} = $props();

	/** Made here and not yet in the page's data. */
	let made = $state<C[]>([]);
	const all = $derived([...collections, ...made.filter((m) => !collections.some((c) => c.id === m.id))]);
	const named = (c: C) => {
		const p = c.parentId ? all.find((x) => x.id === c.parentId) : null;
		return p ? `${p.name} › ${c.name}` : c.name;
	};
	const picked = $derived(all.filter((c) => !c.smart));
	const smart = $derived(all.filter((c) => c.smart));
	const toggle = (id: string) => (value = value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

	let open = $state(false);
	let name = $state('');
	let busy = $state(false);
	let problem = $state('');
	let field = $state<HTMLInputElement>();
	let opener = $state<HTMLButtonElement>();

	async function add() {
		if (busy) return;
		const n = name.trim();
		if (!n) return void (problem = 'Name the Collection.');
		const had = picked.find((c) => c.name.toLowerCase() === n.toLowerCase());
		if (had) {
			if (!value.includes(had.id)) value = [...value, had.id];
			return void close(had.id);
		}
		busy = true;
		const r = await runAction<{ id: string; name: string }>('?/newCollection', { name: n });
		busy = false;
		if (!r.ok || !r.data) return void (problem = r.error ?? `Couldn’t add ${n}: the app can’t be reached. Try again.`);
		const c = { id: r.data.id, name: r.data.name, parentId: null, smart: false };
		made = [...made, c];
		onadd?.(c);
		value = [...value, c.id];
		// Focus is on the new chip first, so the band's Undo hands it back there.
		await close(c.id);
		const undo = undoWith(`/library/collections/${c.id}?/delete`, {});
		showToast(`Added the Collection ${c.name}. Its rules and Tasks are on its page.`, async () => {
			if (!(await undo())) return false;
			made = made.filter((m) => m.id !== c.id);
			value = value.filter((x) => x !== c.id);
		});
	}
	/** The box closes: focus goes to the chip chosen, or back to + New Collection. */
	async function close(chosen?: string) {
		open = false;
		name = '';
		problem = '';
		await tick();
		(chosen ? document.querySelector<HTMLElement>(`[data-collection="${chosen}"], input[value="${chosen}"]`) : opener)?.focus();
	}
	function start() {
		open = true;
		problem = '';
		queueMicrotask(() => field?.focus());
	}
</script>

<!-- The choices are one track; + New Collection is a verb, so it stands after the track, not in it. -->
{#if rows}
	{#if picked.length}<SheetTicks label="Collections" options={picked.map((c) => ({ value: c.id, label: named(c) }))} on={value} onturn={toggle} />{/if}
	{#if !open}<button type="button" bind:this={opener} onclick={start}>+ New Collection</button>{/if}
{:else}
<div class="l-cluster">
	{#if picked.length}
		<div class="chips" role="group" aria-label="Collections">
			{#each picked as c (c.id)}<button type="button" class="toggle" data-collection={c.id} aria-pressed={value.includes(c.id)} onclick={() => toggle(c.id)}>{named(c)}</button>{/each}
		</div>
	{/if}
	{#if !open}<button type="button" class="quiet" bind:this={opener} onclick={start}>+ New Collection</button>{/if}
</div>
{/if}
{#if open}
	<div class="l-cluster">
		<input
			class="w-text"
			bind:this={field}
			bind:value={name}
			maxlength="60"
			placeholder={ex('collection')}
			aria-label="New Collection’s name"
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					void add();
				} else if (e.key === 'Escape') {
					e.preventDefault();
					void close();
				}
			}}
		/>
		<button type="button" aria-disabled={busy} onclick={add}>{busy ? 'Adding…' : 'Add'}</button>
		<button type="button" class="quiet" onclick={() => close()}>Cancel</button>
	</div>
	{#if problem}<p class="error meta" role="alert">{problem}</p>{/if}
{/if}
{#if smart.length}
	<p class="meta muted">
		Smart ones pick their Tasks by their rules:
		{#each smart as c, i (c.id)}{i ? ', ' : ''}<a href="/library/collections/{c.id}">{named(c)}</a>{/each}.
	</p>
{/if}

<style>
	p {
		margin: 0;
	}
</style>
