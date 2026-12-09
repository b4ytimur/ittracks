<script lang="ts">
	// The ground's fixed layer, under every screen of the app (EL.8). It holds the dust (EL.7), which drifts slowly up
	// behind the page, and the vignette, which darkens the page's corners and stays put while the dots and the grain (on
	// body) scroll under it. It holds nothing to read, focus or press, so assistive tech skips it and the pointer passes
	// through. It is the first child of .app, under everything inside its isolation. Its look is ground.css; the
	// specks are dust.ts.
	import { DUST } from './dust.ts';
	import { readStill, still } from './still.svelte.ts';

	// The dust is drawn once the page has hydrated, so the server's page and the first client render agree, and never
	// while this device's still line says still (EL.13).
	let hydrated = $state(false);
	$effect(() => {
		readStill();
		hydrated = true;
	});
	// While the window isn't focused the dust waits: ground.css pauses it under html.away.
	$effect(() => {
		const root = document.documentElement;
		const away = () => root.classList.add('away');
		const back = () => root.classList.remove('away');
		if (!document.hasFocus()) away();
		addEventListener('blur', away);
		addEventListener('focus', back);
		return () => {
			removeEventListener('blur', away);
			removeEventListener('focus', back);
			back();
		};
	});
</script>

<div class="ground" aria-hidden="true">
	{#if hydrated && !still.on}
		<div class="dust">
			{#each DUST as m, i (i)}
				<span class="mote" data-path={m.path} data-soft={m.soft} style:--mote-x={m.x} style:--mote-y={m.y} style:--mote-size={m.size} style:--mote-bright={m.bright} style:--mote-peak={m.peak} style:--mote-drift={m.drift} style:--mote-delay={m.delay} style:--mote-sway={m.sway}><i></i></span>
			{/each}
		</div>
	{/if}
	<div class="vignette"></div>
</div>
