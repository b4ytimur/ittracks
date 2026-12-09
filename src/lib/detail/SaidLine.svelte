<script lang="ts">
	// One value of a record: a label over the sentence it means. It opens where it stands. A change
	// that would rewrite past days waits here for its own Save; every other change saves by itself. A waiting line says
	// "not saved" in its name too, and its Save or Cancel hands focus back to the line, not to the page, as the buttons go.
	import { tick, type Snippet } from 'svelte';

	let {
		id,
		label,
		words,
		open = $bindable(false),
		always = false,
		lead = false,
		held = false,
		was = '',
		effect: effectText = '',
		saving = false,
		problem = '',
		onsave,
		oncancel,
		onremove,
		removeLabel,
		children,
		question
	}: {
		id: string;
		label: string;
		words: string;
		open?: boolean;
		/** Always open, with no fold: a page that shows every control at once (Settings, TS.15). */
		always?: boolean;
		lead?: boolean;
		/** Changed, and waiting for its Save. */
		held?: boolean;
		/** What it said before. */
		was?: string;
		/** What saving it does. */
		effect?: string;
		saving?: boolean;
		problem?: string;
		onsave?: () => void;
		oncancel?: () => void;
		onremove?: () => void;
		/** The remove button's words, naming what it removes; with none it says Remove and is named for its line. */
		removeLabel?: string;
		children: Snippet;
		/** The one question a held change asks. */
		question?: Snippet;
	} = $props();

	let line = $state<HTMLElement>();
	/** Save or Cancel was pressed: once the line no longer waits, focus goes back to it. */
	let settling = $state(false);
	$effect(() => {
		if (!settling || held) return;
		settling = false;
		void tick().then(() => {
			const to = line?.querySelector<HTMLElement>('.su-said > .fold') ?? line?.querySelector<HTMLElement>('.su-body input, .su-body select, .su-body textarea, .su-body button');
			if (to && (document.activeElement === document.body || !document.activeElement?.isConnected)) to.focus();
		});
	});
	const named = $derived(held ? `${id}-l ${id}-p ${id}-w` : `${id}-l ${id}-w`);
</script>

<div class="su-value" class:su-lead={lead} class:su-always={always} class:open={open || always} id="line-{id}" bind:this={line}>
	<div class="su-said">
		{#if !always}<button type="button" class="fold" aria-expanded={open} aria-labelledby={named} onclick={() => (open = !open)}><span class="chev" aria-hidden="true">›</span></button>{/if}
		<div class="su-text">
			<span class="su-lab"><span class="su-label meta" id="{id}-l">{label}</span>{#if held}<span class="tag pending" id="{id}-p"><span aria-hidden="true">→ </span>not saved</span>{/if}</span>
			<span class="su-words" id="{id}-w">{words}</span>
		</div>
	</div>
	{#if open || always}
		<div class="su-body" role="group" aria-labelledby={held ? `${id}-l ${id}-p` : `${id}-l`} aria-describedby="{id}-w">
			{@render children()}
			{#if problem}<p class="error meta" role="alert">{problem}</p>{/if}
			{#if held}
				<div class="su-held">
					{#if was}<p class="meta su-was">Was {was}</p>{/if}
					{#if effectText}<p class="meta">{effectText}</p>{/if}
					{@render question?.()}
					<div class="l-cluster">
						<button type="button" aria-disabled={saving} onclick={() => !saving && ((settling = true), onsave?.())}>{saving ? 'Saving…' : `Save ${label.toLowerCase()}`}</button>
						<button type="button" onclick={() => ((settling = true), oncancel?.())}>Cancel</button>
						{#if onremove}<button type="button" class="quiet su-end" aria-label={removeLabel ? undefined : `Remove ${label.toLowerCase()}`} onclick={onremove}>{removeLabel ?? 'Remove'}</button>{/if}
					</div>
				</div>
			{:else if onremove}
				<div class="l-cluster"><button type="button" class="quiet su-end" aria-label={removeLabel ? undefined : `Remove ${label.toLowerCase()}`} onclick={onremove}>{removeLabel ?? 'Remove'}</button></div>
			{/if}
		</div>
	{/if}
</div>

<style>
	p {
		margin: 0;
	}
</style>
