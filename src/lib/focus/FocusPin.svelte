<script lang="ts">
	// The focus timer's pin (focus-tab.css .focus-pin): while a round runs, is paused or waits to start, and the title
	// line's timer has scrolled out of view, the same timer stays at the top of the page's column. Back at the top it
	// goes, and with nothing running nothing stays (P.53). A page without a title line's timer shows it whenever the
	// timer runs. It hides only by scrolling, never as the full screen opens, so focus can come back to it as it closes.
	import { page } from '$app/state';
	import { tick, type ComponentProps } from 'svelte';
	import FocusTab from './FocusTab.svelte';
	import { focus } from './focus.svelte';

	let { initial = null, shown = false }: ComponentProps<typeof FocusTab> = $props();

	const clock = $derived(focus.read ? focus.clock : (initial?.held?.clock ?? null));
	const live = $derived(!!clock && clock.status !== 'idle');
	// Whether the title line's timer is out of view: watched on each page, while the timer is live.
	let away = $state(false);
	$effect(() => {
		void page.url; // each page draws its own title line
		if (!live) return;
		let seen: IntersectionObserver | null = null;
		let done = false;
		void tick().then(() => {
			if (done) return;
			const tab = document.querySelector('.titlebar > .focus-tab');
			if (!tab) return void (away = true);
			seen = new IntersectionObserver(([e]) => (away = !e.isIntersecting));
			seen.observe(tab);
		});
		return () => {
			done = true;
			seen?.disconnect();
			away = false;
		};
	});
</script>

{#if live && away}<div class="focus-pin"><FocusTab {initial} {shown} /></div>{/if}
