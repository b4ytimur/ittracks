<script lang="ts">
	// A sheet from the bottom of the screen (sheet.css): what else there is to one thing, under the thumb, over the page it
	// is about. It is a modal dialog, so the page behind keeps still and focus goes back to what opened it. Close, Esc and
	// a tap beside it close it; Close is a word, since a × in a sheet takes something away. What is in it stays drawn while
	// it is closed: a form in it can be sent by the press that closes it. While a box in it is typed in, it stands on the
	// keyboard, not under it.
	import type { Snippet } from 'svelte';
	import { keyboardOver } from './keyboard.ts';

	let {
		title,
		line = '',
		note = '',
		open = $bindable(false),
		children,
		foot
	}: {
		title: string;
		/** Under the title: what it comes to now ("20 min · 07:30"). */
		line?: string;
		/** A second line, in words ("After I pour my morning coffee"). */
		note?: string;
		/** Whether it is open, to read; show and close move it. */
		open?: boolean;
		children: Snippet;
		foot?: Snippet;
	} = $props();

	const uid = $props.id();
	let dialog = $state<HTMLDialogElement>();

	export function show() {
		if (!dialog || dialog.open) return;
		dialog.showModal();
		open = true;
	}
	/** At once, so a press that closes it can move the focus right after. */
	export function close() {
		if (dialog?.open) dialog.close();
		open = false;
	}
	let keys = $state<ReturnType<typeof keyboardOver>>(null);
	$effect(() => {
		const seen = window.visualViewport;
		if (!open || !seen) return;
		const look = () => (keys = keyboardOver(window.innerHeight, seen));
		look();
		seen.addEventListener('resize', look);
		seen.addEventListener('scroll', look);
		return () => {
			seen.removeEventListener('resize', look);
			seen.removeEventListener('scroll', look);
			keys = null;
		};
	});
	// The page can go while the sheet is open (a link in it): nothing is left over it.
	$effect(() => () => dialog?.close());
</script>

<!-- The dialog's own box is all .sheet-body, so a press on the dialog itself is one beside it. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" class:over-keys={!!keys} style:--keys={keys ? `${keys.covers}px` : null} style:--room={keys ? `${keys.room}px` : null} bind:this={dialog} aria-labelledby={uid} tabindex="-1" onclose={() => (open = false)} onclick={(e) => e.target === dialog && close()}>
	<div class="sheet-body">
		<header class="sheet-head">
			<div class="sheet-words">
				<h2 class="sheet-title" id={uid}>{title}</h2>
				{#if line}<p class="meta num">{line}</p>{/if}
				{#if note}<p class="meta">{note}</p>{/if}
			</div>
			<button type="button" class="quiet" onclick={close}>Close</button>
		</header>
		{@render children()}
		{@render foot?.()}
	</div>
</dialog>
