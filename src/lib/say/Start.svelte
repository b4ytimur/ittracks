<script lang="ts">
	// An empty Today: the box first, then the other ways in. Three ready-made habits to add in one press, as they come,
	// with Undo (they turn between visits); each pack chip opens the Gallery's habits for that kind of tracking (adding
	// one brings the pack); Gallery, a template file, or the steps, which on a phone are its name and its kind. The first
	// time, a tour says what a habit is, where Tasks come from and where the Gallery is; while it stands, the box keeps its
	// own hint back.
	import { untrack } from 'svelte';
	import { hintNow } from '#lib/hints.ts';
	import { seenHints } from '#lib/hints-client.svelte.ts';
	import { slugsOfPack } from '#lib/gallery/packs-of.ts';
	import { picksAt } from '#lib/gallery/picks.ts';
	import { PACKS } from '#lib/packs.ts';
	import { turnNow } from '#lib/turn.svelte.ts';
	import Tour from '#lib/ui/Tour.svelte';
	import { readPhone } from '#lib/wide.ts';
	import Box from './Box.svelte';
	import { addFrom } from './add';

	let { areas = [] }: { areas?: { id: string; name: string }[] } = $props();

	const phone = readPhone();
	const touring = $derived(hintNow(seenHints(), ['start-tour']) === 'start-tour');
	const packs = PACKS.map((p) => ({ ...p, count: slugsOfPack(p.id).length })).filter((p) => p.count > 0);
	const picks = untrack(() => picksAt(turnNow()));
	let busy = $state('');
	let problem = $state('');

	/** As it comes: its questions keep their suggestions, and Today shows it at once. */
	async function add(slug: string) {
		if (busy) return;
		busy = slug;
		problem = '';
		const body = new FormData();
		body.set('plain', 'on');
		body.set('addAreas', 'on');
		problem = await addFrom(`/gallery/${slug}?/add`, body, '/');
		busy = '';
	}
</script>

<Tour id="start-tour" />
<Box {areas} quiet={touring} />
<section class="ob-sec" aria-label="Add one as it comes">
	<p class="meta muted">Or add one as it comes</p>
	<div class="chips">
		{#each picks as p (p.slug)}<button type="button" aria-disabled={!!busy} aria-label="Add {p.name} as it comes" onclick={() => add(p.slug)}>{busy === p.slug ? 'Adding…' : `+ ${p.name}`}</button>{/each}
	</div>
	{#if problem}<p class="error meta" role="alert">{problem}</p>{/if}
</section>
<section class="ob-sec" aria-label="Or start from">
	<p class="meta muted">Or start from</p>
	<div class="chips">
		{#each packs as p (p.id)}<a class="button" href="/gallery?pack={p.id}" aria-label="{p.name}: {p.count === 1 ? 'one habit' : `${p.count} habits`} in the Gallery">{p.name}</a>{/each}
	</div>
	<div class="l-cluster"><a class="button" href="/gallery">Gallery</a><a class="button" href="/habits/import">Add a template file</a><a class="quiet" href="/habits/new?mode=guided">{phone.current ? 'By hand' : 'Step by step'}</a></div>
</section>

<style>
	p {
		margin: 0;
	}
</style>
