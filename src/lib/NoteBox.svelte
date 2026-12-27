<script lang="ts">
	// A Markdown note box: plain text that grows as you type, a Write / Preview switch and a
	// tiny toolbar. What is stored stays plain Markdown, so it exports to Obsidian unchanged.
	import Markdown from '#lib/Markdown.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';

	let {
		value = $bindable(''),
		label = 'Notes',
		placeholder = 'Markdown works: **bold**, - lists, [links](https://…)',
		rows = 3,
		max = 20000,
		name,
		hint
	}: {
		value?: string;
		label?: string;
		placeholder?: string;
		rows?: number;
		max?: number;
		/** Set when the box is part of a plain form post. */
		name?: string;
		hint?: string;
	} = $props();

	let view = $state<'write' | 'preview'>('write');
	const preview = $derived(view === 'preview');
	let box = $state<HTMLTextAreaElement | null>(null);
	const id = `note-${Math.random().toString(36).slice(2, 9)}`;

	/** Grow with the text, up to most of the screen. In a sheet that is closed there is nothing to measure yet. */
	function fit() {
		if (!box?.offsetParent) return;
		box.style.height = 'auto';
		box.style.height = `${Math.min(box.scrollHeight + 2, window.innerHeight * 0.7)}px`;
	}
	$effect(() => {
		void value;
		void preview;
		queueMicrotask(fit);
	});

	/** Wrap the selection (or a placeholder word) in Markdown marks. */
	function wrap(before: string, after: string, fallback: string) {
		if (!box) return;
		const { selectionStart: a, selectionEnd: b } = box;
		const picked = value.slice(a, b) || fallback;
		value = value.slice(0, a) + before + picked + after + value.slice(b);
		queueMicrotask(() => {
			box?.focus();
			box?.setSelectionRange(a + before.length, a + before.length + picked.length);
		});
	}

	/** Start each selected line (or the current one) with a list mark. */
	function list() {
		if (!box) return;
		const a = value.lastIndexOf('\n', box.selectionStart - 1) + 1;
		const end = value.indexOf('\n', box.selectionEnd);
		const b = end === -1 ? value.length : end;
		const lines = value.slice(a, b).split('\n').map((l) => (l.startsWith('- ') ? l : `- ${l}`));
		value = value.slice(0, a) + lines.join('\n') + value.slice(b);
		queueMicrotask(() => box?.focus());
	}
</script>

<div class="notebox">
	<div class="head">
		<label for={id} class="lbl">{label}</label>
		{#if !preview}
			<div class="tools" role="toolbar" aria-label="{label}: formatting">
				<button type="button" aria-label="Bold" onclick={() => wrap('**', '**', 'bold')}><b>B</b></button>
				<button type="button" aria-label="List" onclick={list}>•</button>
				<!-- Two links of a chain, drawn in the ink: no emoji, as Bold's B and List's bullet are letters. -->
				<button type="button" aria-label="Link" onclick={() => wrap('[', '](https://)', 'link')}
					><svg viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
						><path d="M6.5 9.5l3-3" /><path d="M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1" /><path d="M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1" /></svg
					></button
				>
			</div>
		{/if}
		<Segmented options={[{ value: 'write', label: 'Write' }, { value: 'preview', label: 'Preview' }]} bind:value={view} label="{label}: view" />
	</div>
	{#if preview}
		<div class="preview" aria-live="polite">
			{#if value.trim()}<Markdown text={value} />{:else}<span class="muted">Nothing written yet.</span>{/if}
		</div>
		{#if name}<input type="hidden" {name} {value} />{/if}
	{:else}
		<textarea {id} {name} bind:this={box} bind:value {rows} maxlength={max} {placeholder} oninput={fit}></textarea>
	{/if}
	{#if hint}<p class="muted hint">{hint}</p>{/if}
</div>

<style>
	.notebox {
		margin-top: var(--space-tight);
	}
	.head {
		flex-wrap: wrap;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-inline);
	}
	.lbl {
		flex: 1;
		min-width: 0;
	}
	.tools {
		flex-wrap: wrap;
		display: flex;
		gap: var(--space-inline);
	}
	/* Square M buttons with one glyph each, as the stepper's − and +; the Write / Preview switch is Segmented's, Chip's track. */
	.tools > button {
		inline-size: var(--control-md);
		padding-inline: 0;
	}
	textarea {
		margin-top: var(--space-tight);
		resize: vertical;
	}
	/* Under a coarse pointer the tools' and the switch's hit areas reach 6px under their 32px line, so the box starts
	   8px under it, where taps are its own. */
	@media (pointer: coarse) {
		textarea {
			margin-top: var(--space-inline);
		}
	}
	.preview {
		margin-top: var(--space-tight);
		min-height: 3.2rem;
		padding: calc(var(--space-tight) - 1px) var(--space-inline); /* the text starts where the textarea's does */
		border: 1px dashed var(--line);
		border-radius: var(--radius-control);
		background: var(--surface-raised);
	}
	.hint {
		font-size: var(--font-size-chip);
		margin: var(--space-tight) 0 0;
	}
</style>
