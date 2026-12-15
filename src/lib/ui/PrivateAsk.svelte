<script lang="ts">
	// The passcode form: on the layer over the page (PrivateLock, from Show them) or on /private, where a link to a locked
	// habit's page lands. Right, every page reloads with the private habits shown; wrong, it says so here. Without script
	// the form goes to /private and back to this page. `onright` hears the server take it, `onshown` the page load them in,
	// `onwrong` a refusal.
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { showPrivate } from '#lib/private/client.svelte.ts';

	let { cancel, to, onshown, onright, onwrong }: { cancel?: () => void; to?: string; onshown?: () => void; onright?: () => void; onwrong?: () => void } = $props();
	const uid = $props.id();
	let passcode = $state('');
	let problem = $state('');
	let busy = $state(false);
	let field = $state<HTMLInputElement>();
	$effect(() => void tick().then(() => field?.focus()));

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		const sent = await showPrivate(passcode, onright);
		busy = false;
		if (sent.ok) {
			passcode = '';
			problem = '';
			onshown?.();
			return;
		}
		problem = sent.problem;
		field?.select();
		onwrong?.();
	}
</script>

<form class="ask private-ask" method="POST" action="/private?/show" onsubmit={submit} aria-label="Show private habits">
	<input type="hidden" name="to" value={to ?? page.url.pathname + page.url.search} />
	<label class="label" for="{uid}-pc">Passcode</label>
	<div class="l-cluster">
		<input
			id="{uid}-pc"
			class="w-text"
			name="passcode"
			type="password"
			autocomplete="off"
			autocapitalize="none"
			autocorrect="off"
			spellcheck="false"
			required
			bind:this={field}
			bind:value={passcode}
			aria-invalid={problem ? 'true' : undefined}
			aria-describedby="{uid}-m {uid}-h"
		/>
		<button aria-disabled={busy} data-reserve="Show them">Show them</button>
		{#if cancel}<button type="button" class="quiet" onclick={cancel}>Cancel</button>{/if}
	</div>
	<p class="error meta" id="{uid}-m" role="alert">{problem}</p>
	<p class="field-hint meta" id="{uid}-h">Shows every private habit on every page, until you hide them or 10 minutes pass with nothing done.</p>
</form>

<style>
	.private-ask > .l-cluster {
		margin-block-start: 0;
	}
	.private-ask p {
		margin: 0;
	}
	.private-ask .error:empty {
		display: none;
	}
</style>
