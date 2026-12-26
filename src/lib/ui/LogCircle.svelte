<script lang="ts">
	// A row's log on a phone (day-list.css): one circle at its end, large enough for a thumb, and nothing else. Empty, a tap is
	// Done; with a + and a ring round it, a tap adds one step toward the day's number; what can't be done in one tap (a full
	// log to open, Resisted) is a word on a small button instead. Logged, it is filled with a ✓ and a tap takes it back.
	// Every other way to log is in the row's sheet (LogSheet), where a wider screen has LogControl's ⋯.
	import { enhance } from '#lib/enhance.ts';
	import type { Way } from './Ways.svelte';

	let {
		name,
		act,
		part,
		done,
		undo
	}: {
		name: string;
		/** What a tap does. */
		act?: Way;
		/** A step: how far toward the day's number the row is, 0 to 1. */
		part?: number;
		/** Logged: what it came to, in words ("Done at Target"), or skipped, or a day that can only be looked at (missed). */
		done?: { said: string; skipped: boolean; mark?: string };
		/** What takes it back. */
		undo?: Way;
	} = $props();

	const uid = $props.id();
	const way = $derived(done ? undo : act);
	const says = $derived(!done ? `${act?.label ?? ''}: ${name}` : undo ? `${done.said}: ${name}. Undo` : `${done.said}: ${name}`);
	const word = $derived(!done && part === undefined && act && act.label !== 'Done' ? act.label : '');
</script>

{#snippet face()}
	<span class="log-disc" class:word={!!word} class:full={done && !done.skipped && !done.mark} aria-hidden="true">
		{#if part !== undefined && !done}<svg class="log-ring" width="36" height="36" viewBox="0 0 36 36" fill="none" stroke-width="3"><circle cx="18" cy="18" r="16.5" pathLength="100" stroke-dasharray="{Math.min(1, Math.max(0, part)) * 100} 100" /></svg>{/if}
		{#if word}{word}
		{:else if done || part !== undefined}<svg class="mark" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d={!done ? 'M12 5.5v13M5.5 12h13' : done.mark ? 'M7 12h10' : done.skipped ? 'M5 12h12M12.5 7l5 5-5 5' : 'M5.5 12.5l4.2 4.2 8.8-9.2'} /></svg>{/if}
	</span>
{/snippet}

{#if way?.action}
	<!-- Drawn anew for another log (the row stays from day to day), so what it does after is about that one. -->
	{#key `${way.action} ${way.fields?.occurrence ?? ''}`}
		<form id={uid} method="POST" action={way.action} use:enhance={way.submit ?? (() => {})} hidden>
			{#each Object.entries(way.fields ?? {}) as [k, v] (k)}<input type="hidden" name={k} value={v} />{/each}
		</form>
	{/key}
{/if}
{#if way?.href}
	<a class="log-circle log-act" href={way.href} aria-label={says}>{@render face()}</a>
{:else if way}
	<button type={way.action ? 'submit' : 'button'} class="log-circle {done ? 'log-undo' : 'log-act'}" form={way.action ? uid : undefined} aria-label={says} onclick={way.onselect}>{@render face()}</button>
{:else if done}
	<span class="log-circle"><span class="vh">{done.said}</span>{@render face()}</span>
{/if}
