<script lang="ts">
	// A note that saves itself a moment after you stop typing, and when you leave the page; offline it waits on this
	// device and syncs later (the outbox). The day note, a routine's own note and a habit's note on a past day not finished
	// (the log screen, the day's row on Today) are this. It keeps the note it was
	// opened for: what is typed is saved there, even when a save waiting is sent after the page moved on. A note for
	// another day or routine is a new one ({#key} where it stands).
	import { untrack, type Snippet } from 'svelte';
	import NoteBox from '#lib/NoteBox.svelte';
	import { save as send } from '#lib/outbox.svelte.ts';

	let {
		text,
		url,
		fields,
		label,
		what,
		placeholder,
		rows = 3,
		foot,
		value = $bindable(untrack(() => text)),
		onsend,
		onwrite
	}: {
		/** The note as it is kept now. */
		text: string;
		/** The form action that keeps it. */
		url: string;
		/** What that action is sent besides the text. */
		fields: [string, string][];
		label: string;
		/** The note in the words of a save that waits: "Day note". */
		what: string;
		placeholder?: string;
		rows?: number;
		/** What stands at the end of its status line (a link). */
		foot?: Snippet;
		/** What is typed, for a page that also sends it along with something else (a log's Finish). */
		value?: string;
		/** Each save, as it is sent: the text it keeps. */
		onsend?: (text: string) => void;
		/** What it says, as it is typed, for a second place that shows it. */
		onwrite?: (text: string) => void;
	} = $props();

	let saved = untrack(() => text);
	/** Where it is kept, read once with the text it starts from. */
	const target = untrack(() => ({ url, what, fields: fields.map(([k, v]) => [k, v] as [string, string]) }));
	let status = $state<'idle' | 'saving' | 'saved' | 'local' | 'error'>('idle');
	let why = $state('');
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function save() {
		const now = value;
		if (now === saved) return;
		status = 'saving';
		onsend?.(now);
		const a = await send(target.url, [...target.fields, ['text', now]], target.what);
		if (a.kind === 'refused') {
			why = a.why;
			status = 'error';
			return;
		}
		saved = now;
		status = a.kind === 'saved' ? 'saved' : 'local';
	}

	$effect(() => {
		void value;
		untrack(() => {
			onwrite?.(value);
			if (value === saved) return;
			clearTimeout(timer);
			timer = setTimeout(save, 1200);
		});
		return () => clearTimeout(timer);
	});

	// Leaving the page right after typing still saves.
	$effect(() => {
		const flush = () => {
			if (value !== saved) {
				clearTimeout(timer);
				void save();
			}
		};
		window.addEventListener('pagehide', flush);
		return () => {
			window.removeEventListener('pagehide', flush);
			flush();
		};
	});

	const statusText = $derived(
		{ idle: '', saving: 'Saving…', saved: 'Saved', local: 'Saved on this device', error: `Couldn't save: ${why} It will try again when you type.` }[status]
	);
</script>

<NoteBox bind:value {label} {rows} {placeholder} />
<div class="foot">
	<span class="muted meta" role="status">{statusText}</span>
	{@render foot?.()}
</div>

<style>
	.foot {
		display: flex;
		justify-content: space-between;
		gap: var(--space-inline);
		margin-top: var(--space-tight);
	}
</style>
