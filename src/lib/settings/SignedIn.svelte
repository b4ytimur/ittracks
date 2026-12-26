<script lang="ts">
	// The other devices this account is signed in on: each a row, and logging one out asks, as it has to sign in again.
	import { refreshAll } from '$app/navigation';
	import { runAction, showToast } from '#lib/toast.svelte.ts';
	import Ask from '#lib/ui/Ask.svelte';
	import { dayWords } from './day.ts';

	type Device = { id: string; name: string | null; createdAt: Date | null; lastUsedAt: Date | null };
	let { others, problem = $bindable('') }: { others: Device[]; problem?: string } = $props();

	const nameOf = (d: Device) => d.name ?? 'A device';
	const seen = (d: Device) => [d.createdAt ? `Since ${dayWords(d.createdAt)}` : 'Since before the last update', d.lastUsedAt ? `last here ${dayWords(d.lastUsedAt)}` : 'not here since'].join(', ');
	/** One of them, or all without one. */
	async function logOut(one?: Device) {
		const r = await runAction('/settings?/logOutElsewhere', one ? { id: one.id } : {});
		problem = r.ok ? '' : (r.error ?? 'Not logged out: ittracks can’t be reached. Try again.');
		if (r.ok) showToast(one ? `${nameOf(one)} is logged out.` : 'Only this device is signed in now.');
		await refreshAll();
	}
</script>

{#if others.length}
	<ul>
		{#each others as d (d.id)}
			<li class="act-row">
				<div>
					<strong>{nameOf(d)}</strong>
					<p class="meta muted">{seen(d)}</p>
				</div>
				<Ask label="Log out" text="Log out {nameOf(d)}? It has to sign in again, and what was logged there without a connection is sent then." act="Log out {nameOf(d)}" keep="Keep it signed in" onact={() => logOut(d)} />
			</li>
		{/each}
	</ul>
	{#if others.length > 1}
		<div><Ask label="Log out everywhere else" text="Log out all {others.length} other devices? Each has to sign in again, and what was logged there without a connection is sent then." act="Log out all {others.length}" keep="Keep them signed in" onact={() => logOut()} /></div>
	{/if}
{/if}

<style>
	p {
		margin: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
</style>
