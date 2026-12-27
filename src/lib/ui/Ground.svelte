<script lang="ts" module>
	/** Where the dust was when this page last took it down, in this tab: null until then, so hydration draws what the server drew. */
	let leftAt: number | null = null;
</script>

<script lang="ts">
	// The ground's fixed layer, under every screen of the app (EL.8). It holds the dust (EL.7), which drifts slowly up
	// behind the page, and the vignette, which darkens the page's corners and stays put while the dots and the grain (on
	// body) scroll under it. It holds nothing to read, focus or press, so assistive tech skips it and the pointer passes
	// through. It is the first child of .app, under everything inside its isolation. Its look is ground.css; the
	// specks are dust.ts.
	import { DUST, DUST_COOKIE, dustClock } from './dust.ts';
	import { isStill, readStill } from './still.svelte.ts';

	let {
		stillAtLoad = false,
		clock = 0
	}: {
		/** The still line as the server read it (the `still` cookie), until the browser has read its own. */
		stillAtLoad?: boolean;
		/** How far along its drift the dust was when the last page was left (the `dust` cookie), in seconds. */
		clock?: number;
	} = $props();

	// The server draws the dust, so it is there from the first paint, and draws it as far along as the last page left
	// it: a reload carries on rather than starting the dust over. Drawn again later (back from a page outside the app),
	// it carries on from where it was taken down.
	// svelte-ignore state_referenced_locally
	const start = leftAt ?? clock;
	let dust = $state<HTMLElement>();
	$effect(readStill);
	// When the page is about to be left, or the dust is taken down, keep how far along it is. beforeunload comes before a
	// reload's request goes out, so the server draws the reloaded page from it; pagehide is too late for that.
	$effect(() => {
		const keep = () => {
			const ran = dust?.querySelector('.mote')?.getAnimations()[0]?.currentTime;
			if (typeof ran !== 'number') return; // still, or less motion: nothing moved
			leftAt = dustClock(start + ran / 1000);
			document.cookie = `${DUST_COOKIE}=${leftAt}; path=/; max-age=31536000; samesite=lax`;
		};
		addEventListener('beforeunload', keep);
		addEventListener('pagehide', keep);
		return () => {
			removeEventListener('beforeunload', keep);
			removeEventListener('pagehide', keep);
			keep();
		};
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
	{#if !isStill(stillAtLoad)}
		<div class="dust" bind:this={dust} style:--dust-clock={start}>
			{#each DUST as m, i (i)}
				<span class="mote" data-path={m.path} data-soft={m.soft} style:--mote-x={m.x} style:--mote-y={m.y} style:--mote-size={m.size} style:--mote-bright={m.bright} style:--mote-peak={m.peak} style:--mote-drift={m.drift} style:--mote-delay={m.delay} style:--mote-sway={m.sway}><i></i></span>
			{/each}
		</div>
	{/if}
	<div class="ends"><div></div><div></div></div>
	<div class="vignette"></div>
</div>
