<script lang="ts">
	// The passcode form: on the lock screen over the page (PrivateLock; `lock`: no box, centred, its label
	// read but not shown, since the screen's title says it) or on /private, in Ask's box, where a link to a locked habit's
	// page lands. Right, every page reloads with the private habits shown; wrong, it says so here. Without script the form
	// goes to /private and back to this page. `onright` hears the server take it, `onshown` the page load them in, `onwrong`
	// a refusal, `ontype` how many characters are in the field.
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import { showPrivate } from '#lib/private/client.svelte.ts';

	let {
		cancel,
		to,
		lock = false,
		onshown,
		onright,
		onwrong,
		ontype
	}: { cancel?: () => void; to?: string; lock?: boolean; onshown?: () => void; onright?: () => void; onwrong?: () => void; ontype?: (count: number) => void } = $props();
	const uid = $props.id();
	let passcode = $state('');
	let problem = $state('');
	let busy = $state(false);
	let field = $state<HTMLInputElement>();
	$effect(() => void tick().then(() => field?.focus()));
	$effect(() => {
		const count = [...passcode].length;
		untrack(() => ontype?.(count)); // only the field's length: what the caller reads doesn't call it again
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		problem = ''; // the same words again are said again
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

<form class={['private-ask', lock ? 'lock-ask' : 'ask']} method="POST" action="/private?/show" onsubmit={submit} aria-label="Show private habits">
	<input type="hidden" name="to" value={to ?? page.url.pathname + page.url.search} />
	<label class={['label', lock && 'vh']} for="{uid}-pc">Passcode</label>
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
		{#if cancel && !lock}<button type="button" class="quiet" onclick={cancel}>Cancel</button>{/if}
	</div>
	{#if cancel && lock}<button type="button" class="quiet" onclick={cancel}>Cancel</button>{/if}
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
	/* On the lock screen: no box, every part centred under the padlock and the title. */
	.lock-ask {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-inline);
		text-align: center;
	}
	.lock-ask > .l-cluster {
		justify-content: center;
	}
</style>
