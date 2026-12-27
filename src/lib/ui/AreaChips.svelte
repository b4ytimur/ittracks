<script lang="ts">
	// Which Area a habit or Task is in: None and each Area as chips, and + New Area at the end, so the first Area (or a
	// missing one) is made where it is needed, not on another page. A new Area is added at once, chosen, and said in the
	// band with Undo; its colour, icon and place are set in Settings › Areas, whatever a list is grouped by. As the box
	// closes, focus goes to the chip it chose, or back to + New Area, never to the page.
	import { tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { showToast } from '#lib/toast.svelte.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import { addAreaNamed } from './area-add';
	import SheetPick from './SheetPick.svelte';

	type Area = { id: string; name: string; icon?: string | null };
	let {
		areas,
		value = $bindable(),
		label = 'Area',
		icons = false,
		rows = false,
		onadd
	}: {
		areas: Area[];
		/** The chosen Area's id, or null for None. */
		value: string | null;
		label?: string;
		/** Show each Area's icon before its name. */
		icons?: boolean;
		/** In a phone's sheet: a row for each, with a ✓ on the one chosen, in place of the chips. */
		rows?: boolean;
		/** A new Area was made here. */
		onadd?: (a: Area) => void;
	} = $props();

	/** Made here and not yet in the page's data. */
	let made = $state<Area[]>([]);
	const uid = $props.id();
	const all = $derived([...areas, ...made.filter((m) => !areas.some((a) => a.id === m.id))]);
	let open = $state(false);
	let name = $state('');
	let busy = $state(false);
	let problem = $state('');
	let field = $state<HTMLInputElement>();
	let chips = $state<HTMLElement>();
	let opener = $state<HTMLButtonElement>();

	const said = (a: Area) => `${icons && a.icon ? `${a.icon} ` : ''}${a.name}`;
	/** The one chosen, as it stands on the page. */
	const chosenOne = () => (rows ? document.querySelector<HTMLElement>(`input[name="${uid}"]:checked`) : chips?.querySelector<HTMLElement>('[aria-pressed="true"]'));

	/** The box closes: focus goes to the chip chosen, or back to + New Area. */
	async function close(chosen = false) {
		open = false;
		name = '';
		await tick();
		(chosen ? chosenOne() : opener)?.focus();
	}

	/** Take a new Area back (its Undo). */
	const send = (body: object) => fetch('/api/areas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);

	async function add() {
		if (busy) return;
		const n = name.trim();
		if (!n) return void (problem = 'Name the Area.');
		const had = all.find((a) => a.name.toLowerCase() === n.toLowerCase());
		if (had) {
			value = had.id;
			return void close(true);
		}
		busy = true;
		const r = await addAreaNamed(n);
		busy = false;
		if (!r.ok) return void (problem = r.error);
		const a = r.area;
		made = [...made, { id: a.id, name: n }];
		onadd?.({ id: a.id, name: n });
		value = a.id;
		problem = '';
		// Focus is on the new chip first, so the band's Undo hands it back there.
		await close(true);
		if (!a.existed)
			showToast(`Added the Area ${n}. Set its colour and icon in Settings, under Areas.`, async () => {
				const back = await send({ op: 'delete', id: a.id });
				if (!back?.ok) return false;
				made = made.filter((m) => m.id !== a.id);
				if (value === a.id) value = null;
				await refreshAll();
			});
	}
	function start() {
		open = true;
		problem = '';
		queueMicrotask(() => field?.focus());
	}
</script>

<!-- The choices are one track; + New Area is a verb, so it stands after the track, not in it. -->
{#if rows}
	<SheetPick {label} name={uid} bind:value options={[{ value: null, label: 'None' }, ...all.map((a) => ({ value: a.id as string | null, label: said(a) }))]} />
	{#if !open}<button type="button" bind:this={opener} onclick={start}>+ New Area</button>{/if}
{:else}
<div class="l-cluster">
	<div class="chips" role="group" aria-label={label} bind:this={chips}>
		<button type="button" class="toggle" aria-pressed={!value} onclick={() => (value = null)}>None</button>
		{#each all as a (a.id)}<button type="button" class="toggle" aria-pressed={value === a.id} onclick={() => (value = a.id)}>{said(a)}</button>{/each}
	</div>
	{#if !open}<button type="button" class="quiet" bind:this={opener} onclick={start}>+ New Area</button>{/if}
</div>
{/if}
{#if open}
	<div class="l-cluster">
		<input
			class="w-text"
			bind:this={field}
			bind:value={name}
			maxlength="40"
			placeholder={ex('area')}
			aria-label="New Area’s name"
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
