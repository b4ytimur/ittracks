<script lang="ts">
	// Where a link to a locked private habit's page lands (src/lib/server/withhold.ts): the passcode, then that page. The
	// tab says only "Private habit", so the title of the page asked for never shows.
	import { goto } from '$app/navigation';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import PrivateAsk from '#lib/ui/PrivateAsk.svelte';

	let { data } = $props();
</script>

<svelte:head><title>Private habit · ittracks</title></svelte:head>

<TitleLine title="Private habit" back={{ href: '/', label: 'Today' }} hint="This page holds a private habit. Show your private habits to open it." privateLine={false} />

<div>
	<PrivateAsk to={data.to} onshown={() => goto(data.to, { replaceState: true })} />
	<p class="meta private-forgot">Forgot it? <a href="/settings#private">Set a new one</a> with your recovery phrase{data.canPassword ? ' or your sign-in password' : ''}.</p>
</div>

<style>
	.private-forgot {
		margin: var(--space-inline) 0 0;
		color: var(--ink-muted);
	}
</style>
