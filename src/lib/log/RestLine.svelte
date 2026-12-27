<script lang="ts">
	// The rest between two sets, in a place's sheet on a phone: the sheet stands over the band that shows it otherwise
	// (Band), so it says the same clock and has the same two buttons. The band goes on under it: it buzzes, and forgets a
	// rest nobody came back to.
	import { endRest, moreRest, rest, restText } from '#lib/rest.svelte.ts';

	let at = $state(Date.now());
	const running = $derived(!!rest.now);
	$effect(() => {
		if (!running) return;
		at = Date.now();
		const t = setInterval(() => (at = Date.now()), 250);
		return () => clearInterval(t);
	});
</script>

{#if rest.now}
	<div class="lg-rest" role="group" aria-label={rest.now.name ?? 'Rest'}>
		<span class="num" role="timer">{restText(rest.now.end, at, rest.now.name)}</span>
		<button type="button" aria-label="15 s more: {rest.now.name ?? 'Rest'}" onclick={() => moreRest(15)}>+15 s</button>
		<button type="button" aria-label="Skip: {rest.now.name ?? 'Rest'}" onclick={endRest}>Skip</button>
	</div>
{/if}
