<script lang="ts">
	// What a link with a key alone did: one sentence. Signed in, the answer is on Today, and this page only asks, when
	// another site opened the link.
	let { data } = $props();
</script>

<svelte:head><title>{data.name} · ittracks</title></svelte:head>

{#if data.link}
	<h1 class="card-title">Log {data.name}?</h1>
	<p>{data.message}</p>
	<div class="l-cluster"><a class="button primary" href={data.link} data-sveltekit-reload>Log it</a><a class="button" href="/">Don’t log it</a></div>
{:else}
	<p class="card-title" class:error={!data.ok} role={data.ok ? 'status' : 'alert'}>{data.ok ? '✓ ' : ''}{data.message}</p>
{/if}
