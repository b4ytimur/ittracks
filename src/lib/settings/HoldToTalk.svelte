<script lang="ts">
	// Holding a phone's + to talk: on once this server has the files it reads speech with. They are fetched once, by a
	// press here, and it says how far they are for as long as they come. Whoever presses it may have a phone in the hand, so
	// it says which device all of that is on.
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

<SheetPart name="Hold the + to talk" note="On a phone: hold the +, say it, let go, and it is done, with one Undo. Your words show while you talk. The computer ittracks runs on makes them out of your voice, so only the words go to Anthropic, as if you had typed them." wide="group" blocks>
	{#if is.state === 'off'}
		{#if is.failed}<p class="notice" role="alert">{is.failed}</p>{/if}
		<p class="meta">That computer downloads {mb(is.total)} for it, once, from Hugging Face. Nothing is downloaded to your phone. It takes about 1.5 GB of the computer’s memory from when you open the app on a phone until three quiet minutes later.</p>
		<div><button type="button" onclick={() => set(true)}>Download to that computer</button></div>
	{:else if is.state === 'getting'}
		<p class="status-text" role="status">The computer ittracks runs on is downloading: {mb(is.got)} of {mb(is.total)}</p>
		<progress max={is.total} value={is.got} aria-label="Downloading"></progress>
		<div><button type="button" onclick={() => set(false)}>Stop</button></div>
	{:else}
		<p class="status-text">On. A tap on the + still opens the panel.</p>
		<div><Ask label="Turn off holding to talk" text="Turn it off? Its files ({mb(is.total)}) are deleted from the computer ittracks runs on, and turning it on again downloads them again." act="Delete the files" onact={() => set(false)} /></div>
	{/if}
	{#if problem}<p class="notice" role="alert">{problem}</p>{/if}
</SheetPart>

<style>
	p {
		margin: 0;
	}
</style>
