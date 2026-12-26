<script lang="ts">
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { CATEGORY_ORDER, WANTS } from '#lib/gallery/wants.ts';
	import { pick } from '#lib/examples.ts';
	import { GALLERY_LINES } from '#lib/hints/start.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { addFrom } from '#lib/say/add.ts';
	import Box from '#lib/say/Box.svelte';
	import { showToast } from '#lib/toast.svelte.ts';
	import { ex, turnNow } from '#lib/turn.svelte.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import { readPhone } from '#lib/wide.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import Hint from '#lib/ui/Hint.svelte';

	let { data } = $props();
	const phone = readPhone();

	let q = $state('');
	let days = $state<'' | 'few' | 'most'>('');
	let minutes = $state<'' | '15' | '30' | '60'>('');
	let noEquipment = $state(false);
	let problem = $state('');
	let busy = $state('');
	/** What the box at the end says: a search that found nothing can start from there. */
	let say = $state('');
	const line = untrack(() => pick(GALLERY_LINES, turnNow(), 'gallery-line'));
	const searchHint = untrack(() => `Search, such as ${ex('gallerySearch')}`);

	type Item = (typeof data.items)[number];
	const want = (c: string) => WANTS[c] ?? c;
	// Every filter applies to your templates as it does to the ready-made ones.
	const matches = (i: Item) => {
		const text = q.trim().toLowerCase();
		return (
			(!text || text.split(/\s+/).every((w) => `${i.name} ${i.description} ${i.category} ${want(i.category)}`.toLowerCase().includes(w))) &&
			(days !== 'few' || (i.daysPerWeek !== null && i.daysPerWeek <= 3)) &&
			(days !== 'most' || (i.daysPerWeek !== null && i.daysPerWeek >= 4)) &&
			(!minutes || (i.minutesPerDay !== null && i.minutesPerDay <= Number(minutes))) &&
			(!noEquipment || !i.equipment.length) &&
			(!data.pack || i.packs.includes(data.pack.id))
		);
	};
	const yours = $derived(data.yours.filter(matches));
	const shown = $derived(data.items.filter(matches));
	const categories = $derived([...new Set(shown.map((i) => i.category))].sort((a, b) => (CATEGORY_ORDER.indexOf(a) + 1 || 99) - (CATEGORY_ORDER.indexOf(b) + 1 || 99)));
	const groups = $derived([...(yours.length ? [{ title: 'Your templates', items: yours }] : []), ...categories.map((c) => ({ title: want(c), items: shown.filter((i) => i.category === c) }))]);
	const filtered = $derived(!!(q.trim() || days || minutes || noEquipment));
	const clear = () => {
		q = '';
		days = minutes = '';
		noEquipment = false;
	};
	const asks = (n: number) => (n ? `asks ${n === 1 ? 'one thing' : `${n} things`}` : '');
	const facts = (i: Item) =>
		[i.inside ? `${i.inside + 1} habits` : '', i.direction === 'break' ? 'to stop' : '', i.daysPerWeek ? (i.daysPerWeek === 7 ? 'daily' : `${i.daysPerWeek} days a week`) : '', i.minutesPerDay ? `${i.minutesPerDay} min` : '', i.equipment.join(', '), asks(i.asks)]
			.filter(Boolean)
			.join(' · ');
	/** As it comes: its questions keep their suggestions. */
	async function add(i: Item) {
		if (busy) return;
		busy = i.slug;
		const body = new FormData();
		body.set('plain', 'on');
		body.set('addAreas', 'on');
		problem = await addFrom(`/gallery/${i.slug}?/add`, body, data.pack ? `/gallery?pack=${data.pack.id}` : '/gallery');
		busy = '';
	}

	/** The pack alone, from its chip on an empty Today: its units, measures and Task types, with Undo. */
	const packs = (body: object) => fetch('/api/packs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
	async function takePack(id: string, name: string, brings: string) {
		const r = await packs({ op: 'take', id });
		const d = await r?.json().catch(() => ({}));
		if (!r?.ok) return void (problem = d?.error ?? `${name} wasn’t taken: the app couldn’t be reached. Nothing was changed; try again.`);
		showToast(`The ${name} pack is yours: ${brings}`, async () => (await packs({ op: 'undo', undo: d.undo }))?.ok ?? false);
		await refreshAll();
	}
	// Once one of your own is kept here, the hint about keeping one has done its job.
	$effect(() => {
		if (data.yours.length) untrack(() => retireHint('gallery-yours'));
	});
	/** Start the search that found nothing as a habit of your own, in the box below. */
	function sayIt() {
		say = q.trim();
		document.querySelector<HTMLInputElement>('#gallery-say input')?.focus();
	}
</script>

<svelte:head><title>Gallery · ittracks</title></svelte:head>

<TitleLine title="Gallery" back={phone.current ? { href: '/settings', label: 'More' } : { href: '/habits', label: 'Habits' }} hint={line} />
<Hint id="gallery-yours" when={!data.yours.length && data.habitCount > 0 && !data.pack} />

{#if data.pack}
	{@const p = data.pack}
	<div class="notice" role="status">
		<span class="notice-text">{p.taken ? `Habits that use ${p.name}, a pack you have.` : `Habits that use ${p.name}. Adding one brings the ${p.name} pack: ${p.brings}`}</span>
		<span class="notice-acts">
			{#if !p.taken}<button type="button" class="quiet" onclick={() => takePack(p.id, p.name, p.brings)}>Take {p.name} without a habit</button>{/if}
			<a class="quiet" href="/gallery">Show every habit</a>
		</span>
	</div>
{/if}

<div class="search" role="search">
	<label class="vh" for="gallery-q">Search the Gallery</label>
	<input id="gallery-q" type="search" bind:value={q} placeholder={searchHint} autocomplete="off" />
	{#if q}<button type="button" class="quiet glyph search-clear focus-inset" aria-label="Clear search" onclick={() => (q = '')}>×</button>{/if}
</div>
<div class="l-cluster filters">
	<select bind:value={days} aria-label="Days per week"><option value="">Any days</option><option value="few">3 days or fewer</option><option value="most">4 days or more</option></select>
	<select bind:value={minutes} aria-label="Time per day"><option value="">Any time</option><option value="15">15 min or less</option><option value="30">30 min or less</option><option value="60">An hour or less</option></select>
	<label class="check"><input type="checkbox" class="pick" bind:checked={noEquipment} /> Nothing needed</label>
</div>
{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#each groups as g (g.title)}
	<section class="ob-sec" aria-label={g.title}>
		<GroupHeading title={g.title} count={String(g.items.length)} />
		<ul class="elist">
			{#each g.items as i (i.slug)}
				<li class="row">
					<div class="card link">
						<div class="content">
							<a class="name" href="/gallery/{i.slug}">{i.name}</a>
							<p class="meta-line meta muted">{facts(i) || i.description}</p>
						</div>
						<span class="verb"><button type="button" class="quiet" aria-label="Add {i.name} as it comes" aria-disabled={!!busy} onclick={() => add(i)}>{busy === i.slug ? 'Adding…' : 'Add'}</button></span>
					</div>
				</li>
			{/each}
		</ul>
	</section>
{:else}
	<EmptyState kind="filtered" text="Nothing matches." onclear={filtered ? clear : undefined} />
	{#if q.trim()}<p class="meta"><button type="button" class="link" onclick={sayIt}>Make “{q.trim()}” a habit of your own</button></p>{/if}
{/each}

<section class="ob-sec" id="gallery-say" aria-label="A habit of your own">
	<Box question="Not here? Say it in a line" bind:text={say} areas={data.areas} />
</section>

<style>
	.filters {
		margin-block: var(--space-inline) var(--space-group);
	}
	.filters select {
		width: auto;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	p {
		margin: 0;
	}
	/* The row opens the template; its Add stays above that. */
	.card.link .verb {
		position: relative;
		z-index: var(--z-raised);
	}
</style>
