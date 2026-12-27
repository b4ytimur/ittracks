<script lang="ts">
	// Connecting an AI assistant: pick the assistant, make its key here, follow its own steps, and see
	// it connect. Each assistant is a row of data below; its steps are the only part that differs.
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetPick from '#lib/ui/SheetPick.svelte';
	import { readPhone } from '#lib/wide.ts';
	import { onDestroy } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { deserialize } from '$app/forms';
	import Copy from './Copy.svelte';

	let {
		origin,
		discovery,
		script = null,
		scopes,
		keyText,
		keys = []
	}: {
		origin: string;
		/** The desktop app: the script finds it on this computer, so no address is pinned. */
		discovery: boolean;
		/** The script's whole path once downloaded, when the server knows it (the browser is on its computer). */
		script?: string | null;
		scopes: Record<string, string>;
		/** A key made under Keys or pasted under Quick-log links, as the examples show it. */
		keyText: string;
		/** The keys there are, newest first: an assistant's own key, made here before, says whether it was used. */
		keys?: { id: string; name: string; lastUsedAt: Date | string | null }[];
	} = $props();
	const phone = readPhone();

	type Client = 'desktop' | 'code' | 'other' | 'remote';
	/** label: its chip. name: in a sentence. keyName: what its key is called under Keys. */
	const CLIENTS: { id: Client; label: string; name: string; keyName: string }[] = [
		{ id: 'desktop', label: 'Claude Desktop', name: 'Claude Desktop', keyName: 'Claude Desktop' },
		{ id: 'code', label: 'Claude Code', name: 'Claude Code', keyName: 'Claude Code' },
		{ id: 'other', label: 'Cursor and others', name: 'the assistant', keyName: 'AI assistant' },
		{ id: 'remote', label: 'ChatGPT, Claude on the web', name: '', keyName: '' }
	];
	/** What an assistant's key may do unless changed: analyse, log when asked, and set up habits with you. */
	const SUGGESTED = ['read', 'log', 'edit'];
	const scopeNames: Record<string, string> = { read: 'Read', log: 'Log', notes: 'Notes', export: 'Export', edit: 'Edit', private: 'Private habits' };

	let client = $state<Client>('desktop');
	const chosen = $derived(CLIENTS.find((c) => c.id === client)!);
	let picked = $state(SUGGESTED.filter((s) => s in scopes));
	/** The key made here. Shown until the page is left: it is pasted into the assistant. */
	let mine = $state<{ id: string; name: string; secret: string } | null>(null);
	let busy = $state(false);
	let problem = $state('');
	const key = $derived(mine?.secret ?? keyText);

	async function make() {
		if (busy) return;
		busy = true;
		problem = '';
		const body = new FormData();
		body.set('name', chosen.keyName);
		body.set('limit', 'all');
		for (const s of picked) body.append('scope', s);
		try {
			const res = await fetch('/settings?/createKey', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
			const r = deserialize(await res.text());
			if (r.type === 'success') {
				mine = (r.data as { created: { id: string; name: string; secret: string } }).created;
				used = null;
				await refreshAll();
			} else problem = (r.type === 'failure' && (r.data as { error?: string })?.error) || 'Not made.';
		} catch {
			problem = 'Not made: ittracks can’t be reached. Try again.';
		}
		busy = false;
	}

	// ----- Seeing it connect: the assistant's first call uses the key. -----
	let used = $state<Date | null>(null);
	let timer: ReturnType<typeof setInterval> | undefined;
	const WAIT_MS = 15 * 60_000;
	$effect(() => {
		const id = mine?.id;
		clearInterval(timer);
		if (!id) return;
		const since = Date.now();
		timer = setInterval(async () => {
			if (Date.now() - since > WAIT_MS) return clearInterval(timer);
			try {
				const res = await fetch(`/api/keys/${id}`, { headers: { accept: 'application/json' } });
				if (res.status === 404) return clearInterval(timer);
				const at = res.ok ? ((await res.json()) as { lastUsedAt: string | null }).lastUsedAt : null;
				if (!at) return;
				used = new Date(at);
				clearInterval(timer);
				await refreshAll();
			} catch {
				// Offline for a moment: try again on the next tick.
			}
		}, 3000);
	});
	onDestroy(() => clearInterval(timer));
	const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	/** The assistant's key made before (here, on an earlier visit), newest first: still connected after a reload. */
	const before = $derived(mine ? null : (keys.find((k) => k.name === chosen.keyName) ?? null));
	const usedAt = $derived(before?.lastUsedAt ? new Date(before.lastUsedAt) : null);
	/** The day it was used, as Keys says it: "today", or the date. */
	const day = (d: Date) => (d.toDateString() === new Date().toDateString() ? 'today' : `on ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })}`);

	// ----- The steps that need the script on this computer -----
	// It lives in ~/.ittracks: macOS doesn't let Claude Desktop read Documents, Desktop or Downloads.
	const get = $derived(`mkdir -p ~/.ittracks && curl -fsS ${origin}/ittracks-mcp.mjs -o ~/.ittracks/ittracks-mcp.mjs`);
	const env = $derived(discovery ? { ITTRACKS_KEY: key } : { ITTRACKS_URL: origin, ITTRACKS_KEY: key });
	// A client runs it without a shell, so it needs the whole path: the server's word for it when it
	// knows it, else the one `echo` prints, put in place of the placeholder.
	const PLACEHOLDER = '/Users/you/.ittracks/ittracks-mcp.mjs';
	const download = $derived(script ? get : `${get} && echo ~/.ittracks/ittracks-mcp.mjs`);
	const config = $derived(JSON.stringify({ mcpServers: { ittracks: { command: 'node', args: [script ?? PLACEHOLDER], env } } }, null, 2));
	// --scope user: every project of yours sees it, not only the folder the command ran in.
	const code = $derived(`${get} && claude mcp add --scope user ittracks ${Object.entries(env).map(([k, v]) => `-e ${k}=${v}`).join(' ')} -- node ~/.ittracks/ittracks-mcp.mjs`);
</script>

<div class="l-stack" style="--gap: var(--space-inline)">
	{#if phone.current}<SheetPart name="Your assistant"><SheetPick label="Your assistant" bind:value={client} options={CLIENTS.map((c) => ({ value: c.id, label: c.label }))} /></SheetPart>
	{:else}<div class="chips" role="radiogroup" aria-label="Your assistant">
		{#each CLIENTS as c (c.id)}<label class="toggle"><input type="radio" class="vh" name="assistant" value={c.id} bind:group={client} /><span data-reserve={c.label}>{c.label}</span></label>{/each}
	</div>{/if}

	<SheetPart name={client === 'remote' ? 'Not yet' : 'What to do'} blocks>
	{#if client === 'remote'}
		<p class="meta">ChatGPT, and Claude on the web and on phones, connect from their companies' servers, not from your computer. They can only reach ittracks at a public HTTPS address with sign-in, which it doesn't offer yet. Use Claude Desktop, Claude Code or another assistant on your computer.</p>
	{:else}
		<ol class="meta steps">
			<li>
				{#if mine}
					<div class="l-stack" style="--gap: var(--space-tight)" role="status">
						<span><strong>Copy the key “{mine.name}”</strong>. It is shown only once; keep it like a password.</span>
						<Copy text={mine.secret} label="the key {mine.name}" />
					</div>
				{:else}
					<div class="l-stack" style="--gap: var(--space-tight)">
						{#if before}
							<span role="status">{#if usedAt}<strong>Connected.</strong> The key “{before.name}” was last used {day(usedAt)}.{:else}The key “{before.name}” is made, and {chosen.name} hasn’t used it yet.{/if} Keys has it.</span>
						{/if}
						<span>{before ? `Or make a new key for ${chosen.name}` : `Make a key for ${chosen.name}`}. It may:</span>
						<div class="l-cluster">
							{#each Object.keys(scopes) as s (s)}<label class="check"><input type="checkbox" class="pick" value={s} bind:group={picked} /> {scopeNames[s] ?? s}</label>{/each}
						</div>
						<span class="field-hint">Read lets it analyse, Log lets it log when you ask, Edit lets it set up and change habits with you. Notes lets it read your notes and journal.</span>
						<div><button type="button" aria-disabled={busy || !picked.length} onclick={make}>{before ? 'Make a new key' : 'Make the key'}</button></div>
						{#if problem}<span role="alert">{problem}</span>{/if}
						{#if keyText !== 'itk_…' && client !== 'desktop'}<span class="field-hint">Or use the key you made under Keys: the commands below have it.</span>{/if}
					</div>
				{/if}
			</li>
			{#if client === 'desktop'}
				<li>
					<div class="l-stack" style="--gap: var(--space-tight)">
						<div><a class="button" href="/settings/ittracks.mcpb" download>Download the Claude extension</a></div>
						<span>Open the file: double-click it, or drag it onto Claude Desktop. Press Install, paste the key when Claude asks for it, and turn the extension on. Nothing else to install.</span>
					</div>
				</li>
			{:else if client === 'code'}
				<li>In Terminal, this puts the script in <code>~/.ittracks/</code> and adds it to Claude Code for all your projects: <Copy text={code} label="the Claude Code command" /> If ittracks is there already, run <code>claude mcp remove --scope user ittracks</code> first.</li>
			{:else}
				<li>In Terminal, this puts the script in <code>~/.ittracks/</code>{script ? '' : ' and prints its whole path'}: <Copy text={download} label="the download command" /></li>
				<li>Add this to the assistant's MCP settings{#if !script}, with the path the command printed in place of <code>{PLACEHOLDER}</code>{/if}. Cursor, Windsurf and most others take it as it is; VS Code calls <code>mcpServers</code> <code>servers</code>. <Copy lines text={config} label="the MCP config" /></li>
			{/if}
			{#if mine}
				<li role="status">
					{#if used}<strong>Connected.</strong> The key “{mine.name}” was used at {time(used)}. Try asking “How did my habits go this week?”
					{:else}Waiting for {chosen.name} to use the key…{/if}
				</li>
			{/if}
		</ol>
		{#if client !== 'desktop'}<p class="meta">This needs Node.js 18 or newer. If <code>node --version</code> fails in Terminal, install it from nodejs.org.{discovery ? ' The assistant reaches ittracks while the app runs.' : ''}</p>
		{:else}
			<details class="disclosure">
				<summary class="meta"><span class="chev" aria-hidden="true">›</span>Set it up by hand instead</summary>
				<ol class="meta steps">
					<li>This needs Node.js 18 or newer. In Terminal, this puts the script in <code>~/.ittracks/</code>{script ? '' : ' and prints its whole path'}: <Copy text={download} label="the download command" /></li>
					<li>In Claude Desktop: Settings → Developer → Edit Config. Add this{#if !script}, with the path the command printed in place of <code>{PLACEHOLDER}</code>{/if}: <Copy lines text={config} label="the Claude Desktop config" /></li>
				</ol>
				<p class="meta">If you set it up by hand before, take ittracks out of that file once the extension is on, so Claude doesn't have it twice.</p>
			</details>
		{/if}
	{/if}
	</SheetPart>
	<p class="meta">What the assistant reads is sent to its provider, so pick what the key may do with that in mind.</p>
</div>

<style>
	p {
		margin: 0;
	}
	.steps {
		margin: 0;
		padding-inline-start: var(--space-indent);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-inline);
	}
	details > :not(summary) + :not(summary) {
		margin-block-start: var(--space-inline);
	}
</style>
