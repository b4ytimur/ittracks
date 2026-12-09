<script lang="ts">
	// A template file, picked, dropped on the page or pasted as text: checked first, in words. Nothing is added until
	// Add is pressed.
	import TemplateSentence from '#lib/say/TemplateSentence.svelte';
	import { addFrom, retireAddHints } from '#lib/say/add.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { checkTemplate, type TemplateFile } from '#lib/template.ts';
	import { bringsLine, packById } from '#lib/packs.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';

	let { data } = $props();

	let text = $state('');
	let tpl = $state.raw<TemplateFile | null>(null);
	let problem = $state('');
	let busy = $state(false);
	let pasted = $state('');
	/** The paste fold: opened and closed by hand only, never by what its box holds. */
	let pasting = $state(false);
	let dropping = $state(false);

	/** Read what was given, from a file or as text: the template, or why it can't be added. */
	function take(raw: string, what: 'file' | 'text' = 'file') {
		problem = '';
		tpl = null;
		if (!raw.trim()) return;
		const c = checkTemplate(raw, what);
		if (!c.ok) return void (problem = c.why);
		text = raw;
		tpl = c.tpl;
	}
	async function read(file: File | undefined) {
		if (!file) return;
		take(await file.slice(0, 1_000_001).text());
	}
	function drop(e: DragEvent) {
		e.preventDefault();
		dropping = false;
		void read(e.dataTransfer?.files?.[0]);
	}
	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (busy || !tpl) return;
		busy = true;
		const form = e.target as HTMLFormElement;
		problem = await addFrom('?/add', new FormData(form));
		if (!problem) {
			retireHint('import-file');
			retireAddHints(tpl, form);
		}
		busy = false;
	}
</script>

<svelte:head><title>Add a template file · ittracks</title></svelte:head>

<svelte:window
	ondragover={(e) => {
		if (e.dataTransfer?.types.includes('Files')) {
			e.preventDefault();
			dropping = true;
		}
	}}
	ondragleave={(e) => !e.relatedTarget && (dropping = false)}
	ondrop={drop}
/>

<TitleLine title={tpl ? tpl.name : 'Add a template file'} back={{ href: '/habits', label: 'Habits' }} hint={tpl?.description.split('\n')[0] || 'A file someone shared, or one you saved. Pick it, drop it on the page, or paste its text.'} />

<div class="field" class:dropping>
	<label class="label" for="tpl-file">Template file</label>
	<input id="tpl-file" type="file" accept=".json,application/json" onchange={(e) => read(e.currentTarget.files?.[0])} />
	{#if dropping}<p class="field-hint meta">Drop it to read it. Nothing is added yet.</p>{/if}
</div>
<details class="disclosure paste" bind:open={pasting}>
	<summary class="meta"><span class="chev" aria-hidden="true">›</span>Or paste its text</summary>
	<div class="field">
		<label class="label" for="tpl-text">The template’s text</label>
		<textarea id="tpl-text" rows="4" bind:value={pasted} spellcheck="false" autocomplete="off"></textarea>
		<div><button type="button" onclick={() => (pasted.trim() ? take(pasted, 'text') : (problem = 'Paste the template’s text in the box first.'))}>Read it</button></div>
	</div>
</details>
<Hint id="import-file" when={!tpl} />
{#if problem}<p class="notice" data-tone="error" role="alert"><span class="notice-text">{problem}</span></p>{/if}

{#if tpl}
	{#key text}
		<form onsubmit={add}>
			<input type="hidden" name="template" value={text} />
			<TemplateSentence {tpl} today={data.today} libraryNames={data.libraryNames} habitNames={data.habitNames} areaNames={data.areaNames} brings={bringsLine(tpl.packs.filter((id) => !data.packs.includes(id)).flatMap((id) => packById(id) ?? []))} hints />
			<div class="ob-add l-cluster"><button class="primary" aria-disabled={busy}>{busy ? 'Adding…' : tpl.children.length ? `Add these ${tpl.children.length + 1} habits` : 'Add this habit'}</button><span class="meta muted">Anything can be changed on its page afterwards.</span></div>
		</form>
	{/key}
{/if}

<style>
	.paste {
		margin-block: var(--space-inline) var(--space-group);
	}
	.dropping {
		outline: var(--focus-width) dashed var(--focus-ring);
		outline-offset: var(--space-tight);
		border-radius: var(--radius-inset);
	}
	p {
		margin: 0;
	}
</style>
