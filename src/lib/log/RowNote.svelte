<script lang="ts">
	// The box a note on a row (a set) is written in. What is typed goes out as it is typed, so nothing is lost when the
	// sheet round it is swiped away.
	import { NOTE_MOST } from '#lib/row-note.ts';

	let {
		text,
		label,
		onwrite,
		box = $bindable(null)
	}: {
		text: string;
		/** For a screen reader: "Note on set 2 of Squat". */
		label: string;
		onwrite: (text: string) => void;
		box?: HTMLTextAreaElement | null;
	} = $props();
</script>

<textarea class="lg-note-box" rows="3" maxlength={NOTE_MOST} aria-label={label} placeholder="Left heel came up, seat at 4, go heavier next time" value={text} oninput={(e) => onwrite(e.currentTarget.value)} bind:this={box}></textarea>
