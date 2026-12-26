<script lang="ts">
	// Replacing everything with a backup. The server keeps a copy of what is here before it replaces
	// anything, and replaces nothing if it can't.
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { deserialize } from '$app/forms';
	import Ask from '#lib/ui/Ask.svelte';
	import { showToast } from '#lib/toast.svelte.ts';

	/** `also`: where else the data is replaced, with sync on. `copy`: this copy in the backups folder, instead of a file to pick. */
	let { problem = $bindable(''), local = false, also = null, copy }: { problem?: string; local?: boolean; also?: string | null; copy?: string } = $props();

	interface Preview {
		username: string | null;
		exportedAt: string | null;
		includesNotes: boolean;
		counts: Record<string, number>;
	}
	const tables: Record<string, [string, string]> = {
		habit: ['habit', 'habits'],
		task: ['Task', 'Tasks'],
		occurrence: ['habit day', 'habit days'],
		entry: ['logged set or value', 'logged sets and values'],
		slip: ['slip', 'slips'],
		craving: ['craving', 'cravings'],
		dayNote: ['journal day', 'journal days'],
		area: ['Area', 'Areas'],
		identity: ['identity', 'identities']
	};
	const summary = (c: Record<string, number>) =>
		Object.entries(tables)
			.filter(([k]) => c[k])
			.map(([k, [one, many]]) => `${c[k].toLocaleString()} ${c[k] === 1 ? one : many}`)
			.join(', ') || 'nothing';

	let input = $state<HTMLInputElement>();
	let file: File | null = null;
	const source = (): Record<string, string | File> | null => (copy ? { copy } : file && { file });
	let preview = $state<Preview | null>(null);
	let busy = $state('');
	let done = $state('');

	async function post<T>(action: string, fields: Record<string, string | File>): Promise<{ data?: T; error?: string }> {
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		try {
			const res = await fetch(`/settings?/${action}`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
			const r = deserialize(await res.text());
			if (r.type === 'success') return { data: r.data as T };
			return { error: (r.type === 'failure' && (r.data as { error?: string })?.error) || 'That did not work. Nothing was changed.' };
		} catch {
			return { error: 'No answer from the server: it can’t be reached, or the file is too big for it. Nothing was replaced.' };
		}
	}

	async function check() {
		file = input?.files?.[0] ?? null;
		preview = null;
		done = problem = '';
		const from = source();
		if (!from) return;
		busy = copy ? 'Reading the copy…' : 'Reading the file…';
		const r = await post<{ preview: Preview }>('preview', from);
		busy = '';
		if (r.data) preview = r.data.preview;
		else problem = r.error!;
	}

	async function replace() {
		const from = source();
		if (!from || busy) return;
		problem = '';
		busy = 'Restoring…';
		const r = await post<{ imported: Record<string, number>; renumbered: boolean; kept: string }>('import', { ...from, confirm: 'yes' });
		busy = '';
		if (!r.data) return void (problem = r.error!);
		const moved = local && !also ? ' Your data is on this computer now. If a phone or browser is still signed in to your server, sign out there, or what it logs stays on the server.' : '';
		done = `Restored ${summary(r.data.imported)}. What was here before is kept as ${r.data.kept} in the backups folder.${moved}${r.data.renumbered ? ' Another account on this server had the same ids, so they were renumbered: old quick-log links need updating.' : ''}`;
		preview = file = null;
		if (input) input.value = '';
		showToast('Restored from the backup.');
		await refreshAll();
	}
	onMount(() => void (copy && check()));
</script>

{#if !copy}<div class="field"><label class="label" for="restore-file">Backup file</label><input id="restore-file" type="file" accept=".json,application/json" bind:this={input} onchange={check} /></div>{/if}
{#if busy}<p class="meta" role="status">{busy}</p>{/if}
{#if done}<p class="meta" role="status">{done}</p>{/if}
{#if preview}
	<div>
		<p class="meta">
			Made{preview.username ? ` by ${preview.username}` : ''}{preview.exportedAt ? ` on ${new Date(preview.exportedAt).toLocaleString()}` : ''}. It holds {summary(preview.counts)}.{preview.includesNotes ? '' : ' It has no notes and no journal.'}
		</p>
		<Ask label="Replace my data" text="Everything in this account is replaced by what is in the {copy ? 'copy' : 'file'}{also ? `, ${also} too` : ''}, and this can't be undone here. A copy of what is here now is kept in the backups folder first." act="Replace" keep="Keep what is here" onact={replace} />
	</div>
{/if}

<style>
	p {
		margin: 0;
	}
	p + :global(button) {
		margin-block-start: var(--space-inline);
	}
</style>
