<script lang="ts">
	// Ready-made habits and the ones you keep, by what you want. On a phone each want is one folded line, and a habit under
	// it a row: + adds it as it comes, and a tap opens it in a sheet, with what it asks. A search, or a pack, lists its
	// habits at once. The filters are in the ⋯ there, and the box to say your own opens from the last row.
	import { tick, untrack, type ComponentProps } from 'svelte';
	import { goto, preloadData, refreshAll } from '$app/navigation';
	import { CATEGORY_ORDER, WANTS } from '#lib/gallery/wants.ts';
	import { pick } from '#lib/examples.ts';
	import { GALLERY_LINES } from '#lib/hints/start.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { addFrom } from '#lib/say/add.ts';
	import Box from '#lib/say/Box.svelte';
	import TemplateAdd from '#lib/say/TemplateAdd.svelte';
	import { showToast } from '#lib/toast.svelte.ts';
	import { ex, turnNow } from '#lib/turn.svelte.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import { readPhone } from '#lib/wide.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import FoldLine from '#lib/ui/FoldLine.svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import Hint from '#lib/ui/Hint.svelte';
	import LogCircle from '#lib/ui/LogCircle.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';

	let { data } = $props();
	const phone = readPhone();

	let q = $state('');
	const DAYS = [{ value: '', label: 'Any days' }, { value: 'few', label: '3 days or fewer' }, { value: 'most', label: '4 days or more' }] as const;
	const MINUTES = [{ value: '', label: 'Any time' }, { value: '15', label: '15 min or less' }, { value: '30', label: '30 min or less' }, { value: '60', label: 'An hour or less' }] as const;
	let days = $state<(typeof DAYS)[number]['value']>('');
	let minutes = $state<(typeof MINUTES)[number]['value']>('');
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
	/** This page, as it was opened: where adding one stays. */
	const here = $derived(data.pack ? `/gallery?pack=${data.pack.id}` : '/gallery');
	/** As it comes: its questions keep their suggestions. */
	async function add(i: Item) {
		if (busy) return;
		busy = i.slug;
		const body = new FormData();
		body.set('plain', 'on');
		body.set('addAreas', 'on');
		problem = await addFrom(`/gallery/${i.slug}?/add`, body, here);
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
	/** Start the search that found nothing as a habit of your own, in the box below; a phone draws the box now. */
	async function sayIt() {
		say = q.trim();
		saying = true;
		await tick();
		document.querySelector<HTMLInputElement>('#gallery-say input')?.focus();
	}

	// A phone's own: the box is there once it is asked for, one want is open at a time, and a habit opens in a sheet.
	let saying = $state(false);
	let open = $state('');
	const words = (all: readonly { value: string; label: string }[], v: string) => all.find((o) => o.value === v)!.label;
	const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
	const only = $derived([days && words(DAYS, days), minutes && words(MINUTES, minutes), noEquipment && 'Nothing needed'].filter((t) => typeof t === 'string' && t).map((t) => lower(t as string)));
	/** The habit whose sheet is open: its own page's data, and its facts. */
	let seen = $state.raw<{ data: ComponentProps<typeof TemplateAdd>['data']; facts: string } | null>(null);
	let sheet = $state<Sheet>();
	async function see(e: MouseEvent, i: Item) {
		if (e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		const href = `/gallery/${i.slug}`;
		const r = await preloadData(href).catch(() => null);
		// One that asks for the passcode, or can't be read here, opens as a page.
		if (r?.type !== 'loaded' || r.status !== 200) return void goto(href);
		seen = { data: r.data as ComponentProps<typeof TemplateAdd>['data'], facts: facts(i) };
		await tick();
		sheet?.show();
	}
</script>

<svelte:head><title>Gallery · ittracks</title></svelte:head>

<TitleLine title="Gallery" back={phone.current ? { href: '/settings', label: 'More' } : { href: '/habits', label: 'Habits' }} hint={!phone.current ? line : only.length ? `Shows only: ${only.join(', ')}` : undefined} view={filters} />
<Hint id="gallery-yours" when={!phone.current && !data.yours.length && data.habitCount > 0 && !data.pack} />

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
{#if !phone.current}<div class="l-cluster filters">
	<select bind:value={days} aria-label="Days per week">{#each DAYS as o (o.value)}<option value={o.value}>{o.label}</option>{/each}</select>
	<select bind:value={minutes} aria-label="Time per day">{#each MINUTES as o (o.value)}<option value={o.value}>{o.label}</option>{/each}</select>
	<label class="check"><input type="checkbox" class="pick" bind:checked={noEquipment} /> Nothing needed</label>
</div>{/if}
{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if phone.current}
	<div class="found">
		{#if !groups.length}
			<EmptyState kind="filtered" text="Nothing matches." onclear={filtered ? clear : undefined} />
			{#if q.trim() && !saying}<button type="button" onclick={sayIt}>Make “{q.trim()}” a habit of your own</button>{/if}
		{:else if q.trim() || data.pack}
			{@render rows(groups.flatMap((g) => g.items), 'Habits')}
		{:else}
			<div class="card fold-lines">
				{#each groups as g (g.title)}
					<FoldLine title={g.title} count={g.items.length} open={open === g.title} onfold={() => (open = open === g.title ? '' : g.title)}>{@render rows(g.items, g.title)}</FoldLine>
				{/each}
			</div>
		{/if}
	</div>
{:else}{#each groups as g (g.title)}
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
{/each}{/if}

{#if !phone.current || saying}
	<section class="ob-sec" id="gallery-say" aria-label="A habit of your own">
		<Box question="Not here? Say it in a line" bind:text={say} areas={data.areas} />
	</section>
{:else if groups.length}
	<div class="card ways ways-told own"><button type="button" onclick={sayIt}><span class="menu-label">Not here? Say it in a line</span><span class="menu-note meta">Make a habit of your own</span></button></div>
{/if}

{#if phone.current}
	<Sheet title={seen?.data.template.name ?? ''} line={seen?.facts} bind:this={sheet}>
		{#if seen}
			{#if seen.data.template.description}<p class="about">{seen.data.template.description.split('\n')[0]}</p>{/if}
			{#key seen}<TemplateAdd data={seen.data} sentence={false} to={here} ongone={() => sheet?.close()} />{/key}
		{/if}
	</Sheet>
{/if}

<!-- A phone's rows: the name opens the habit in a sheet, + adds it as it comes. -->
{#snippet rows(items: Item[], label: string)}
	<div class="card day-list">
		<ul class="elist" aria-label={label}>
			{#each items as i (i.slug)}
				<li>
					<div class="card">
						<div class="content">
							<a class="name" href="/gallery/{i.slug}" aria-haspopup="dialog" onclick={(e) => see(e, i)}>{i.name}</a>
							<p class="meta-line meta">{facts(i) || i.description}</p>
						</div>
						<div class="verb"><LogCircle name={i.name} act={{ label: 'Add', onselect: () => add(i) }} part={0} /></div>
					</div>
				</li>
			{/each}
		</ul>
	</div>
{/snippet}
<!-- A phone's filters, in the ⋯: each says what it lets through, and opens what else it can. -->
{#snippet filters()}
	<div class="ways ways-said">
		<MenuButton label="Days a week: {words(DAYS, days)}" menuLabel="Days a week" items={DAYS.map((o) => ({ label: o.label, checked: o.value === days, onselect: () => (days = o.value) }))}>
			{#snippet trigger()}<span class="menu-label">Days a week</span><span class="menu-note">{words(DAYS, days)}</span>{/snippet}
		</MenuButton>
		<MenuButton label="Time a day: {words(MINUTES, minutes)}" menuLabel="Time a day" items={MINUTES.map((o) => ({ label: o.label, checked: o.value === minutes, onselect: () => (minutes = o.value) }))}>
			{#snippet trigger()}<span class="menu-label">Time a day</span><span class="menu-note">{words(MINUTES, minutes)}</span>{/snippet}
		</MenuButton>
		<MenuButton label="What it needs: {noEquipment ? 'Nothing needed' : 'Anything'}" menuLabel="What it needs" items={[false, true].map((none) => ({ label: none ? 'Nothing needed' : 'Anything', checked: none === noEquipment, onselect: () => (noEquipment = none) }))}>
			{#snippet trigger()}<span class="menu-label">What it needs</span><span class="menu-note">{noEquipment ? 'Nothing needed' : 'Anything'}</span>{/snippet}
		</MenuButton>
	</div>
	<button type="button" class="primary sheet-act" onclick={(e) => e.currentTarget.closest('dialog')?.close()}>Show {yours.length + shown.length}</button>
{/snippet}

<style>
	.filters {
		margin-block: var(--space-inline) var(--space-group);
	}
	.filters select {
		width: auto;
	}
	.found {
		margin-block-start: var(--space-inline);
	}
	.own {
		margin-block-start: var(--space-group);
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
