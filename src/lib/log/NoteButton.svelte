<script lang="ts">
	// Under a set's numbers: a press writes a note on it. With one written it says so and stands out.
	import type { HTMLButtonAttributes } from 'svelte/elements';

	let { written, on, ...rest }: { written: boolean; /** What it is about, for a screen reader: "set 2 of Squat". */ on: string } & HTMLButtonAttributes = $props();
</script>

<button type="button" class="lg-extra-button" class:written {...rest}
	><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 19.5l1-4L16 5l3 3L8.5 18.5zM14 7l3 3" /></svg><span>{written ? 'Your note' : 'Note'}<span class="vh"> on {on}</span></span></button
>
