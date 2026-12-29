<script lang="ts">
	// Holding a phone's + to talk: on once this server has the files it reads speech with. They are fetched once, by a
	// press here, and it says how far they are for as long as they come.
	import { refreshAll } from '$app/navigation';
	import type { HearState } from '#lib/talk/hear.ts';
	import { runAction, showToast } from '#lib/toast.svelte.ts';
	import Ask from '#lib/ui/Ask.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';

	let { now }: { now: Exclude<HearState, { state: 'none' }> } = $props();

	let newer = $state.raw<HearState | null>(null);
	const is = $derived(newer && newer.state !== 'none' ? newer : now);
	let problem = $state('');
	const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

	const getting = $derived(is.state === 'getting');
	$effect(() => {
		if (!getting) return;
		const t = setInterval(async () => {
			const r = await fetch('/api/hear').catch(() => null);
			const s = r?.ok ? ((await r.json().catch(() => null)) as HearState | null) : null;
			if (!s) return;
			newer = s;
			if (s.state !== 'on') return;
			showToast('Hold a phone’s + to talk.');
			await refreshAll();
		}, 1000);
		return () => clearInterval(t);
	});
	async function set(on: boolean) {
		problem = '';
		const r = await runAction(on ? '/settings?/hear' : '/settings?/hearOff', {});
		if (!r.ok) problem = r.error ?? 'ittracks can’t be reached. Try again.';
		newer = null;
		await refreshAll();
	}
</script>

<SheetPart name="Hold the + to talk" note="On a phone: hold the +, say it, let go, and it is done, with one Undo. Your words show while you talk. This server makes them out of your voice, so only the words go to Anthropic, as if you had typed them." wide="group" blocks>
	{#if is.state === 'off'}
		{#if is.failed}<p class="notice" role="alert">{is.failed}</p>{/if}
		<p class="meta">It needs {mb(is.total)} of files on this server, fetched once from Hugging Face, and about 1.5 GB of its memory while somebody talks.</p>
		<div><button type="button" onclick={() => set(true)}>Get them and turn it on</button></div>
	{:else if is.state === 'getting'}
		<p class="status-text" role="status">Getting the files: {mb(is.got)} of {mb(is.total)}</p>
		<progress max={is.total} value={is.got} aria-label="Getting the files"></progress>
		<div><button type="button" onclick={() => set(false)}>Stop</button></div>
	{:else}
		<p class="status-text">On. A tap on the + still opens the panel.</p>
		<div><Ask label="Turn off holding to talk" text="Turn it off? Its files are deleted here ({mb(is.total)}), and turning it on again fetches them again." act="Delete the files" onact={() => set(false)} /></div>
	{/if}
	{#if problem}<p class="notice" role="alert">{problem}</p>{/if}
</SheetPart>

<style>
	p {
		margin: 0;
	}
</style>
