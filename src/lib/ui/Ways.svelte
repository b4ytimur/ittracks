<script lang="ts" module>
	import type { SubmitFunction } from '$app/forms';

	/** One thing to choose: a form action with its fields, a page to open, or something this page does. */
	export interface Way {
		label: string;
		/** What it comes to, under its name ("45 min"). */
		value?: string;
		action?: string;
		fields?: Record<string, string>;
		submit?: SubmitFunction;
		href?: string;
		onselect?: () => void;
		/** One of a set, and whether it is the one now. */
		checked?: boolean;
		/** With checked: one of several that can be on together (a checklist), not the one of a set. */
		multi?: boolean;
		/** The ghost slot at the end of a list, as a menu row: dashed, with + in the ✓ column (TS.10). */
		ghost?: boolean;
		/** A group's name over the rows after it (the Stats range's Calendar, Rolling, Other). Not a row: the keys pass it,
		 *  and a screen reader skips it, as each row's own name says what it is. */
		heading?: boolean;
		download?: boolean;
	}
</script>

<script lang="ts">
	// The rows of a list of things to choose: what a menu holds (MenuButton), and what stands under a sheet's one large
	// button (LogSheet). Each row is a button, or a link where it opens a page; a row that posts sends its own form, which
	// stands after the rows. The box round them is the caller's, and so is its look (menu.css, sheet.css).
	import { enhance } from '#lib/enhance.ts';

	let {
		items,
		onpick,
		menu = false
	}: {
		items: (Way | '-')[];
		/** A row was pressed: a menu or a sheet closes. It runs before what the row does. */
		onpick?: () => void;
		/** The rows of a role=menu: its keys move through them, not Tab. */
		menu?: boolean;
	} = $props();

	const uid = $props.id();
	const formOf = (i: number) => `${uid}-f${i}`;
	const roleOf = (w: Way) => (!menu ? undefined : w.checked === undefined ? 'menuitem' : w.multi ? 'menuitemcheckbox' : 'menuitemradio');
	const tab = $derived(menu ? -1 : undefined);
</script>

{#each items as w, i (i)}
	{#if w === '-'}
		<hr />
	{:else if w.heading}
		<div class="menu-head" aria-hidden="true">{w.label}</div>
	{:else if w.href}
		<a role={roleOf(w)} tabindex={tab} href={w.href} download={w.download ? '' : undefined} onclick={onpick}><span class="menu-label">{w.label}</span>{#if w.value}<span class="menu-note meta">{w.value}</span>{/if}</a>
	{:else}
		<button type={w.action ? 'submit' : 'button'} class:menu-ghost={w.ghost} role={roleOf(w)} aria-checked={menu ? w.checked : undefined} tabindex={tab} form={w.action ? formOf(i) : undefined} onclick={() => (onpick?.(), w.onselect?.())}
			>{#if w.checked !== undefined || w.ghost}<span class="menu-check" aria-hidden="true">{w.ghost ? '+' : '✓'}</span>{/if}<span class="menu-label">{w.label}</span>{#if w.value}<span class="menu-note meta">{w.value}</span>{/if}</button
		>
	{/if}
{/each}{#each items as w, i (i)}
	{#if w !== '-' && w.action}
		<!-- Drawn anew when it is about another log or does something else, so what it does after is about that. -->
		{#key `${w.action} ${w.fields?.occurrence ?? ''}`}
			<form id={formOf(i)} method="POST" action={w.action} use:enhance={w.submit ?? (() => {})} hidden>
				{#each Object.entries(w.fields ?? {}) as [k, v] (k)}<input type="hidden" name={k} value={v} />{/each}
			</form>
		{/key}
	{/if}
{/each}
