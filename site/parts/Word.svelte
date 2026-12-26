<script lang="ts">
	// A word that changes when it is pressed, as the app's sentences have them. `after` is the mark that follows it (a
	// comma, a full stop). It is inside the button, beside the last word: a button that wraps is a box as wide as its
	// line, and a mark after the box would stand at the line's far end.
	let { word, press, after = '' }: { word: string; press: () => void; after?: string } = $props();
	const cut = $derived(word.lastIndexOf(' ') + 1);
</script>

<button type="button" onclick={press} aria-label="{word}, change it">{word.slice(0, cut)}<span class="last">{word.slice(cut)}<span class="mark">{after}</span></span></button>

<style>
	button {
		display: inline; padding: 0 0.04em; border: 0; background: none; font: inherit; letter-spacing: inherit; text-align: start; cursor: pointer;
		color: var(--accent-ink); text-decoration: underline dashed var(--word-line, 2px); text-decoration-color: var(--line-control); text-underline-offset: 0.2em;
	}
	button:hover { text-decoration-color: var(--ink); }
	.last { white-space: nowrap; }
	/* Its own box, so the word's underline stops before it. */
	.mark { display: inline-block; color: var(--ink); }
</style>
