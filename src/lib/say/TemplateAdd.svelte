<script lang="ts">
	// A template before it is added: its sentence and its questions, Add, Add and change it, its file, and Remove for one of
	// yours. The template's own page holds it, and on a phone the Gallery does in a sheet; `data` is what that page loads,
	// and every act goes to that page's own address, wherever this stands.
	import { goto } from '$app/navigation';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import type { TemplateFile } from '#lib/template.ts';
	import Ways from '#lib/ui/Ways.svelte';
	import { readPhone } from '#lib/wide.ts';
	import { addFrom, retireAddHints } from './add';
	import TemplateSentence from './TemplateSentence.svelte';

	let {
		data,
		sentence = true,
		to,
		ongone
	}: {
		data: {
			slug: string;
			template: TemplateFile;
			/** One you keep, which can be removed. */
			mine: boolean;
			brings: string;
			libraryNames: string[];
			habitNames: string[];
			areaNames: string[];
			areas: { id: string; name: string }[];
			today: string;
		};
		/** Its name and days in a sentence first (TemplateSentence). */
		sentence?: boolean;
		/** Where Add goes next; left out, where the template suggests. */
		to?: string;
		/** It was added or removed: a sheet closes. */
		ongone?: () => void;
	} = $props();

	const phone = readPhone();
	const inside = $derived(data.template.children.length);
	const at = $derived(`/gallery/${data.slug}`);
	let problem = $state('');
	/** What is under way: Add (`add`), Add and change it (`open`), or Remove (`remove`). */
	let busy = $state<'' | 'add' | 'open' | 'remove'>('');
	/** Add and change it opens the habit's own page next, with Undo in the band either way. */
	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		const open = (e.submitter as HTMLButtonElement | null)?.value === 'open';
		busy = open ? 'open' : 'add';
		const form = e.target as HTMLFormElement;
		// Taken now: once added, the page has moved on and its data is the next page's.
		const tpl = data.template;
		problem = await addFrom(`${at}?/add`, new FormData(form), open ? (a) => `/habits/${a.habitId}` : to, ongone);
		if (!problem) retireAddHints(tpl, form);
		busy = '';
	}
	/** Out of your templates at once, with Undo; the Gallery is where it was. */
	async function remove() {
		if (busy) return;
		busy = 'remove';
		const r = await runAction<{ removed: { name: string } }>(`${at}?/delete`, {});
		busy = '';
		if (!r.ok || !r.data) return void (problem = r.error ?? 'Not removed: the app couldn’t be reached. It is still in your templates.');
		ongone?.();
		showToast(`Removed ${r.data.removed.name} from your templates. The habits added from it stay.`, undoWith('/gallery?/restore', { row: JSON.stringify(r.data.removed) }));
		await goto('/gallery', { refreshAll: true });
	}
</script>

<form onsubmit={add}>
	<!-- Its answers, names and picks are this template's own: another template starts afresh. -->
	{#key data.slug}
		<TemplateSentence tpl={data.template} today={data.today} libraryNames={data.libraryNames} habitNames={data.habitNames} areaNames={data.areaNames} areas={data.areas} brings={data.brings} {sentence} hints />
	{/key}
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	<div class="ob-add" class:l-cluster={!phone.current}>
		<button class="primary" value="add" aria-disabled={!!busy}>{busy === 'add' ? 'Adding…' : inside ? `Add these ${inside + 1} habits` : 'Add this habit'}</button>
		<button value="open" aria-disabled={!!busy}>{busy === 'open' ? 'Adding…' : 'Add and change it'}</button>
		{#if !phone.current}<span class="meta muted">Add and change it opens the habit’s page next, to set everything else.</span>{/if}
	</div>
</form>

{#if phone.current}
	<div class="card ways ways-told mine">
		<Ways
			items={[
				{ label: 'Download the file', value: 'Send it to someone: it asks them the same', href: `${at}/template.json`, download: true },
				...(data.mine ? [{ label: 'Remove from your templates', value: 'The habits you added from it stay', onselect: remove }] : [])
			]}
		/>
	</div>
{:else}
	<div class="l-cluster mine">
		<a class="button" href="{at}/template.json" download>Download the file</a>
		{#if data.mine}
			<button type="button" class="quiet" onclick={remove}>Remove from your templates</button>
			<span class="meta muted">Removing it keeps the habits you added from it.</span>
		{:else}
			<span class="meta muted">Send it to someone: it adds the same on their ittracks, with the same questions.</span>
		{/if}
	</div>
{/if}

<style>
	.mine {
		margin-block-start: var(--space-section);
	}
	.mine.ways {
		margin-block-start: var(--space-group);
	}
</style>
