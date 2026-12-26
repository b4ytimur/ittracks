<script lang="ts">
	// Everything else about one row of a phone's list, a tap on its name away (Sheet): what it comes to now, one large button
	// that does what the row's circle does, then every other way to log it and the way to its page. The row keeps to its
	// name, one line and its circle.
	import type { Snippet } from 'svelte';
	import { enhance } from '#lib/enhance.ts';
	import Sheet from './Sheet.svelte';
	import Ways, { type Way } from './Ways.svelte';

	let {
		title,
		line = '',
		note = '',
		act,
		ways = [],
		children
	}: {
		title: string;
		/** What it comes to now ("20 min · 07:30 · streak 19"). */
		line?: string;
		/** When and where, in words ("After I pour my morning coffee"). */
		note?: string;
		/** What the row's circle does, as one large button; taking a log back is a plain one. */
		act?: Way & { quiet?: boolean };
		ways?: (Way | '-')[];
		/** Between the button and the rows: what the row has to say or ask (a suggestion to raise its targets). */
		children?: Snippet;
	} = $props();

	const uid = $props.id();
	let sheet = $state<Sheet>();
	export const show = () => sheet?.show();
	export const close = () => sheet?.close();
</script>

<Sheet {title} {line} {note} bind:this={sheet}>
	{#if act?.action}
		{#key `${act.action} ${act.fields?.occurrence ?? ''}`}
			<form id={uid} method="POST" action={act.action} use:enhance={act.submit ?? (() => {})} hidden>
				{#each Object.entries(act.fields ?? {}) as [k, v] (k)}<input type="hidden" name={k} value={v} />{/each}
			</form>
		{/key}
	{/if}
	{#if act?.href}<a class="button sheet-act" class:primary={!act.quiet} href={act.href} onclick={close}>{act.label}</a>
	{:else if act}<button type={act.action ? 'submit' : 'button'} class="sheet-act" class:primary={!act.quiet} form={act.action ? uid : undefined} onclick={() => (close(), act.onselect?.())}>{act.label}</button>{/if}
	{@render children?.()}
	{#if ways.length}<div class="ways"><Ways items={ways} onpick={close} /></div>{/if}
</Sheet>
