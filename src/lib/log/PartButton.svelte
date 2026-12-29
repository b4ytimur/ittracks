<script lang="ts">
	// Under a set's numbers: a press lets a drop follow straight on from it. While one does it says to what, and stands out;
	// pressed again it is taken away.
	import type { HTMLButtonAttributes } from 'svelte/elements';

	let { label, chosen, mark, on, ...rest }: { label: string; chosen: boolean; mark: string; /** What it follows, for a screen reader: "set 2 of Squat". */ on: string } & HTMLButtonAttributes = $props();
	const DRAWN: Record<string, string> = { '↓': 'M12 5v14M6 13l6 6 6-6', '+': 'M12 5v14M5 12h14' };
</script>

<button type="button" class="lg-extra-button" class:written={chosen} aria-pressed={chosen} {...rest}
	><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={DRAWN[mark]} /></svg><span>{label}<span class="vh"> after {on}</span></span></button
>
