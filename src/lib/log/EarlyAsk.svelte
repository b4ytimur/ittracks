<script lang="ts">
	// The question a habit can ask before it is logged long before its time (its page, When and where): it stands under the
	// control that was tapped, and nothing is logged until it is answered. The safe answer is first and has the focus.
	import { onMount } from 'svelte';
	import { enhance } from '#lib/enhance.ts';
	import type { AsksEarly } from '#lib/engine/day.ts';
	import type { Way } from '#lib/ui/Ways.svelte';

	let {
		name,
		asks,
		now,
		yes,
		onno
	}: {
		name: string;
		asks: AsksEarly;
		/** The time of the tap. */
		now: string;
		/** What the tap would have done: a form action, or something the page does. */
		yes: Pick<Way, 'action' | 'fields' | 'submit' | 'onselect'>;
		onno: () => void;
	} = $props();
	const uid = $props.id();
	let safe = $state<HTMLButtonElement>();
	onMount(() => {
		safe?.focus({ preventScroll: true });
		safe?.closest('.ask')?.scrollIntoView({ block: 'nearest' });
	});
</script>

<div class="ask" role="group" aria-labelledby="{uid}-q">
	<span id="{uid}-q">{name} is set for {asks.part ? `${asks.part}, from ${asks.at}` : asks.at}, and it is {now} now. Log it already?</span>
	{#if yes.action}
		<form id={uid} method="POST" action={yes.action} use:enhance={yes.submit ?? (() => {})} hidden>
			{#each Object.entries(yes.fields ?? {}) as [k, v] (k)}<input type="hidden" name={k} value={v} />{/each}
		</form>
	{/if}
	<div class="l-cluster">
		<button type="button" bind:this={safe} aria-describedby="{uid}-q" onclick={onno}>Not yet</button>
		<button type={yes.action ? 'submit' : 'button'} form={yes.action ? uid : undefined} onclick={() => yes.onselect?.()}>Log it now</button>
	</div>
</div>
