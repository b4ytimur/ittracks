<script lang="ts">
	// Syncing. On a computer: signing in at a server, how it goes, and stopping. On a server others sync through: which
	// computers those are, each with Remove.
	import { refreshAll } from '$app/navigation';
	import { runAction, showToast } from '#lib/toast.svelte.ts';
	import Ask from '#lib/ui/Ask.svelte';
	import { COMPUTER_NAMES, heldWords, hostOf, type SyncNow } from './sync.ts';

	let { now, problem = $bindable('') }: { now: SyncNow; problem?: string } = $props();
	const NO_ANSWER = 'ittracks can’t be reached. Try again.';
	const day = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

	let url = $state('');
	let username = $state('');
	let password = $state('');
	// svelte-ignore state_referenced_locally
	let name = $state(COMPUTER_NAMES[now.os]);
	let busy = $state(false);
	/** What both have, when someone has to say which goes on. */
	type Asks = Record<'mine' | 'theirs', Parameters<typeof heldWords>[0]>;
	let asks = $state<Asks | null>(null);
	const server = $derived(now.member?.server ?? null);
	/** The server took this computer's key away: signing in again is all there is to do. */
	const out = $derived(now.member?.why === 'revoked');

	async function connect(keep?: keyof Asks) {
		if (busy) return;
		busy = true;
		problem = '';
		const r = await runAction<{ joined?: true; asks?: Asks }>('/settings?/syncConnect', { url: server ?? url, username, password, name, keep: keep ?? '' });
		busy = false;
		asks = r.data?.asks ?? null;
		if (!r.ok) {
			problem = r.error ?? NO_ANSWER;
			return void refreshAll();
		}
		// Every page holds what was here until now.
		if (r.data?.joined) location.reload();
	}
	async function act(action: string, fields: Record<string, string>, done?: string) {
		const r = await runAction(`/settings?/${action}`, fields);
		problem = r.ok ? '' : (r.error ?? NO_ANSWER);
		if (r.ok && done) showToast(done);
		await refreshAll();
	}
</script>

{#if now.member}
	{#if server && now.member.at}<p class="meta" role="status">Last in step at {now.member.at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}.</p>{/if}
	{#if !server || out}
		<form class="se-form l-stack" aria-label="Sign in at your server" onsubmit={(e) => (e.preventDefault(), connect())}>
			{#if !server}<div class="field"><label class="label" for="sync-url">Your server’s address</label><input id="sync-url" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://habits.example.org" bind:value={url} required /></div>{/if}
			<div class="field"><label class="label" for="sync-user">Username there</label><input id="sync-user" autocomplete="username" autocapitalize="off" spellcheck="false" bind:value={username} required /></div>
			<div class="field"><label class="label" for="sync-pass">Password there</label><input id="sync-pass" type="password" autocomplete="current-password" bind:value={password} required /></div>
			<div class="field"><label class="label" for="sync-name">Name of this computer</label><input id="sync-name" maxlength="60" bind:value={name} required /></div>
			{#if asks}
				<div class="l-stack" role="alert">
					<p>Both have data: {hostOf(server ?? url)} has {heldWords(asks.theirs)}, and this computer has {heldWords(asks.mine)}. Choose which goes on. It takes the place of the other here, there and on every computer that syncs there. A copy of the other is kept in the backups folder on this computer.</p>
					<div class="l-cluster">
						<button type="button" aria-disabled={busy} onclick={() => connect('theirs')}>Use what is on {hostOf(server ?? url)}</button>
						<button type="button" aria-disabled={busy} onclick={() => connect('mine')}>Use what is on this computer</button>
						<button type="button" class="quiet" onclick={() => (asks = null)}>Cancel</button>
					</div>
				</div>
			{:else}
				<div><button aria-disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></div>
			{/if}
		</form>
	{/if}
	{#if server}
		<div class="l-cluster">
			{#if !out}<button type="button" onclick={() => act('syncAgain', {})}>Sync now</button>{/if}
			<Ask label="Stop syncing" text="Stop syncing on this computer? It keeps all your data and works on its own. What you do here meanwhile is sent if you sign in again." act="Stop syncing" keep="Go on" onact={() => act('syncLeave', {}, 'This computer is on its own now.')} />
		</div>
	{/if}
{/if}
{#if now.computers}
	{#if now.computers.length}
		<ul>
			{#each now.computers as c (c.id)}
				<li class="act-row">
					<div>
						<strong>{c.name}</strong>
						<p class="meta muted">Since {day(c.createdAt)}, {c.lastUsedAt ? `last here ${day(c.lastUsedAt)}` : 'not here since'}</p>
					</div>
					<Ask label="Remove" text="Remove {c.name}? This server stops accepting it. It keeps the copy of your data it has." act="Remove {c.name}" onact={() => act('syncRemove', { id: c.id }, `${c.name} no longer syncs with this server.`)} />
				</li>
			{/each}
		</ul>
	{/if}
	<p class="meta">On a computer, open ittracks, then Settings, Sync, and sign in with this server’s address and your password here.</p>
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
