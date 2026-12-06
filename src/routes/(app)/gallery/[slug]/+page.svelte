<script lang="ts">
	import { goto } from '$app/navigation';
	import TemplateSentence from '#lib/say/TemplateSentence.svelte';
	import { addFrom, retireAddHints } from '#lib/say/add.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';

	let { data } = $props();
	const inside = $derived(data.template.children.length);
	let problem = $state('');
	let busy = $state(false);
	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		const form = e.target as HTMLFormElement;
		problem = await addFrom('?/add', new FormData(form));
		if (!problem) retireAddHints(data.template, form);
		busy = false;
	}
	/** Out of your templates at once, with Undo; the Gallery is where it was. */
	async function remove() {
		if (busy) return;
		busy = true;
		const r = await runAction<{ removed: { name: string } }>('?/delete', {});
		busy = false;
		if (!r.ok || !r.data) return void (problem = r.error ?? 'Not removed: the app couldn’t be reached. It is still in your templates.');
		showToast(`Removed ${r.data.removed.name} from your templates. The habits added from it stay.`, undoWith('/gallery?/restore', { row: JSON.stringify(r.data.removed) }));
		await goto('/gallery', { refreshAll: true });
	}
</script>

<svelte:head><title>{data.template.name} · Gallery · ittracks</title></svelte:head>

<TitleLine title={data.template.name} back={{ href: '/gallery', label: 'Gallery' }} hint={data.template.description.split('\n')[0]} />

{#if data.saved}<p class="notice" role="status"><span class="notice-text">Kept in your templates. Add it from here whenever you like, or download it to send to someone.</span></p>{/if}

<form onsubmit={add}>
	<TemplateSentence tpl={data.template} today={data.today} libraryNames={data.libraryNames} habitNames={data.habitNames} areaNames={data.areaNames} brings={data.brings} hints />
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	<div class="ob-add l-cluster"><button class="primary" aria-disabled={busy}>{busy ? 'Adding…' : inside ? `Add these ${inside + 1} habits` : 'Add this habit'}</button><span class="meta muted">Anything can be changed on its page afterwards.</span></div>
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
