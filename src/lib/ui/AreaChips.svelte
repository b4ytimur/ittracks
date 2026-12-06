<script lang="ts">
	// Which Area a habit or Task is in: None and each Area as chips, and + New Area at the end, so the first Area (or a
	// missing one) is made where it is needed, not on another page. A new Area is added at once, chosen, and said in the
	// band with Undo; its colour, icon and place are set in Settings › Areas, whatever a list is grouped by.
	import { refreshAll } from '$app/navigation';
	import { showToast } from '#lib/toast.svelte.ts';
	import { ex } from '#lib/turn.svelte.ts';

	type Area = { id: string; name: string; icon?: string | null };
	let {
		areas,
		value = $bindable(),
		label = 'Area',
		icons = false,
		onadd
	}: {
		areas: Area[];
		/** The chosen Area's id, or null for None. */
		value: string | null;
		label?: string;
		/** Show each Area's icon before its name. */
		icons?: boolean;
		/** A new Area was made here. */
		onadd?: (a: Area) => void;
	} = $props();

	/** Made here and not yet in the page's data. */
	let made = $state<Area[]>([]);
	const all = $derived([...areas, ...made.filter((m) => !areas.some((a) => a.id === m.id))]);
	let open = $state(false);
	let name = $state('');
	let busy = $state(false);
	let problem = $state('');
	let field = $state<HTMLInputElement>();

	const send = (body: object) => fetch('/api/areas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);

	async function add() {
		const n = name.trim();
		if (!n) return void (problem = 'Name the Area.');
		const had = all.find((a) => a.name.toLowerCase() === n.toLowerCase());
		if (had) {
			value = had.id;
			open = false;
			name = '';
			return;
		}
		busy = true;
		const r = await send({ op: 'add', name: n });
		busy = false;
		const a = r?.ok ? ((await r.json()) as { id: string; existed: boolean } | null) : null;
		if (!a) return void (problem = r ? `Couldn’t add ${n}. Try another name.` : `Couldn’t add ${n}: the app can’t be reached. Try again.`);
		made = [...made, { id: a.id, name: n }];
		onadd?.({ id: a.id, name: n });
		value = a.id;
		open = false;
		name = '';
		problem = '';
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

<div class="chips" role="group" aria-label={label}>
	<button type="button" class="toggle" aria-pressed={!value} onclick={() => (value = null)}>None</button>
	{#each all as a (a.id)}<button type="button" class="toggle" aria-pressed={value === a.id} onclick={() => (value = a.id)}>{icons && a.icon ? `${a.icon} ` : ''}{a.name}</button>{/each}
	{#if !open}<button type="button" class="quiet" onclick={start}>+ New Area</button>{/if}
</div>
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
					open = false;
				}
			}}
		/>
		<button type="button" disabled={busy} onclick={add}>{busy ? 'Adding…' : 'Add'}</button>
		<button type="button" class="quiet" onclick={() => (open = false)}>Cancel</button>
	</div>
	{#if problem}<p class="error meta" role="alert">{problem}</p>{/if}
{/if}
