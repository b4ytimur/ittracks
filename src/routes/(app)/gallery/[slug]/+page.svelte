<script lang="ts">
	import { goto } from '$app/navigation';
	import TemplateSentence from '#lib/say/TemplateSentence.svelte';
	import { addFrom, retireAddHints } from '#lib/say/add.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';

	let { data } = $props();
	const inside = $derived(data.template.children.length);
	let problem = $state('');
	/** What is under way: Add (`add`), Add and change it (`open`), or Remove (`remove`). */
	let busy = $state<'' | 'add' | 'open' | 'remove'>('');
	/** Add goes where the template suggests; Add and change it opens the habit's own page next, with Undo in the band either way. */
	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		const open = (e.submitter as HTMLButtonElement | null)?.value === 'open';
		busy = open ? 'open' : 'add';
		const form = e.target as HTMLFormElement;
		// Taken now: once added, the page has moved on and its data is the next page's.
		const tpl = data.template;
		problem = await addFrom('?/add', new FormData(form), open ? (a) => `/habits/${a.habitId}` : undefined);
		if (!problem) retireAddHints(tpl, form);
		busy = '';
	}
	/** Out of your templates at once, with Undo; the Gallery is where it was. */
	async function remove() {
		if (busy) return;
		busy = 'remove';
		const r = await runAction<{ removed: { name: string } }>('?/delete', {});
		busy = '';
		if (!r.ok || !r.data) return void (problem = r.error ?? 'Not removed: the app couldn’t be reached. It is still in your templates.');
		showToast(`Removed ${r.data.removed.name} from your templates. The habits added from it stay.`, undoWith('/gallery?/restore', { row: JSON.stringify(r.data.removed) }));
		await goto('/gallery', { refreshAll: true });
	}
</script>

<svelte:head><title>{data.template.name} · Gallery · ittracks</title></svelte:head>

<TitleLine title={data.template.name} back={{ href: '/gallery', label: 'Gallery' }} hint={data.template.description.split('\n')[0]} />

{#if data.saved}<p class="notice" role="status"><span class="notice-text">Kept in your templates. Add it from here whenever you like, or download it to send to someone.</span></p>{/if}

<form onsubmit={add}>
	<!-- Its answers, names and picks are this template's own: another template starts afresh. -->
	{#key data.slug}
		<TemplateSentence tpl={data.template} today={data.today} libraryNames={data.libraryNames} habitNames={data.habitNames} areaNames={data.areaNames} areas={data.areas} brings={data.brings} hints />
	{/key}
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	<div class="ob-add l-cluster">
		<button class="primary" value="add" aria-disabled={!!busy}>{busy === 'add' ? 'Adding…' : inside ? `Add these ${inside + 1} habits` : 'Add this habit'}</button>
		<button value="open" aria-disabled={!!busy}>{busy === 'open' ? 'Adding…' : 'Add and change it'}</button>
		<span class="meta muted">Add and change it opens the habit’s page next, to set everything else.</span>
	</div>
</form>

<div class="l-cluster mine">
	<a class="button" href="/gallery/{data.slug}/template.json" download>Download the file</a>
	{#if data.mine}
		<button type="button" class="quiet" onclick={remove}>Remove from your templates</button>
		<span class="meta muted">Removing it keeps the habits you added from it.</span>
	{:else}
		<span class="meta muted">Send it to someone: it adds the same on their ittracks, with the same questions.</span>
	{/if}
</div>

<style>
	.mine {
		margin-block-start: var(--space-section);
	}
</style>
