<script lang="ts">
	// "Say anything" on or off: it is on while there is a key for it. The key is checked with Anthropic before it is kept,
	// and never shown again; which model reads what is said can be changed at any time.
	import { tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { DEFAULT_MODEL, MODELS, type ModelId } from '#lib/tell/tell.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import Ask from '#lib/ui/Ask.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetPick from '#lib/ui/SheetPick.svelte';
	import type { HearState } from '#lib/talk/hear.ts';
	import HoldToTalk from './HoldToTalk.svelte';

	let {
		now,
		hear,
		problem = $bindable('')
	}: {
		/** The model it asks and the end of its key; null while it is off. */
		now: { model: ModelId; hint: string } | null;
		/** Whether this server makes words of speech. */
		hear: HearState;
		problem?: string;
	} = $props();
	const uid = $props.id();

	const NO_ANSWER = 'Not saved: ittracks can’t be reached. Try again.';
	const options = Object.entries(MODELS).map(([value, m]) => ({ value: value as ModelId, label: m.name, note: m.note }));
	/** The model for a key that isn't there yet. */
	let first = $state<ModelId>(DEFAULT_MODEL);
	let key = $state('');
	/** Another key is being put in the place of the one there is. */
	let changing = $state(false);
	let busy = $state(false);
	let box = $state<HTMLInputElement>();

	async function keep(e: SubmitEvent) {
		e.preventDefault();
		if (busy || !key.trim()) return;
		busy = true;
		problem = '';
		const was = !!now;
		const r = await runAction('/settings?/tell', { key, model: now?.model ?? first });
		busy = false;
		if (!r.ok) return void (problem = r.error ?? NO_ANSWER);
		key = '';
		changing = false;
		showToast(was ? 'It uses the new key.' : 'Say anything is on. It is in the panel of a phone’s +.');
		await refreshAll();
	}
	async function pick(model: ModelId) {
		if (!now) return void (first = model);
		const was = now.model;
		problem = '';
		const r = await runAction('/settings?/tell', { model });
		if (!r.ok) problem = r.error ?? NO_ANSWER;
		else showToast(`Say anything asks ${MODELS[model].name}.`, undoWith('/settings?/tell', { model: was }));
		await refreshAll();
	}
	async function off() {
		const r = await runAction('/settings?/tellOff', {});
		if (!r.ok) return void (problem = r.error ?? 'Not taken out: ittracks can’t be reached. Try again.');
		problem = '';
		showToast('Say anything is off, and its key is gone from here.');
		await refreshAll();
	}
	async function another(on: boolean) {
		changing = on;
		key = '';
		problem = '';
		await tick();
		if (on) box?.focus();
	}
</script>

<SheetPart name="What Anthropic gets" wide="group" blocks>
	<p class="meta">What you say, the names of your habits, Tasks and to-dos, how today stands, and what a question needs read, such as a month of logs or a note. Private habits stay out of all of it. By default Anthropic deletes it within 30 days and trains no model on it.</p>
</SheetPart>
<SheetPart name="Your key from Anthropic" wide="group" blocks>
	{#if now && !changing}
		<div class="l-stack">
			<p class="meta">A key that ends in <code>{now.hint}</code>. It is kept on this server only, outside the database, so no backup or export has it.</p>
			<div><button type="button" onclick={() => another(true)}>Use another key</button></div>
		</div>
	{:else}
		<form class="l-stack" onsubmit={keep}>
			<div class="field">
				<label class="vh" for="{uid}-key">Your key from Anthropic</label>
				<p class="field-hint meta" id="{uid}-h">Make one in the <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Claude Console</a>. Anthropic bills what it uses there, apart from any Claude subscription; you can set a limit there too.</p>
				<input id="{uid}-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300" placeholder="sk-ant-…" aria-describedby="{uid}-h" required bind:this={box} bind:value={key} />
			</div>
			<div class="l-cluster"><button aria-disabled={busy}>{busy ? 'Checking the key…' : now ? 'Use this key' : 'Turn it on'}</button>{#if now}<button type="button" class="quiet" onclick={() => another(false)}>Cancel</button>{/if}</div>
		</form>
	{/if}
</SheetPart>
<SheetPart name="Which model reads it" wide="group">
	<SheetPick label="Which model reads it" {options} bind:value={() => now?.model ?? first, () => {}} onpick={pick} />
</SheetPart>
<!-- Without a key too while its files are here, so they can be deleted. -->
{#if hear.state !== 'none' && (now || hear.state !== 'off')}<HoldToTalk now={hear} />{/if}
{#if now}
	<SheetPart name="Turn off Say anything" named={false} blocks>
		<div><Ask label="Turn off Say anything" text="Turn it off? Its key is deleted here. To turn it on again you need a key again." act="Delete the key" onact={off} /></div>
	</SheetPart>
{/if}

<style>
	p {
		margin: 0;
	}
</style>
