<script lang="ts">
	// Backups: how often, where and how many automatic copies, each saved as it is left, with Undo;
	// then every copy in the folder, its ⋯ downloading it or (in the desktop app) putting it back.
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetPick from '#lib/ui/SheetPick.svelte';
	import { readPhone } from '#lib/wide.ts';
	import { refreshAll } from '$app/navigation';
	import { BACKUP_EVERY, copyWords, KEEP_MAX, KEEP_MIN, localDay, nextBackup, type BackupPlan, type BackupState, type Copy } from '#lib/backups.ts';
	import { runAction, showToast } from '#lib/toast.svelte.ts';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import Restore from './Restore.svelte';

	let {
		plan,
		last,
		container,
		copies,
		shell,
		inGroup = false,
		also = null,
		problem = $bindable('')
	}: {
		plan: BackupPlan;
		/** What the last copies did. */
		last: BackupState;
		/** The server runs in Docker, where only a mounted folder outlives a rebuild. */
		container: boolean;
		/** Every copy in the folders, newest first. */
		copies: Copy[];
		/** The desktop app runs the server, on this OS: it can put a copy back and show the folder. */
		shell: 'mac' | 'windows' | 'linux' | null;
		/** With sync on, a copy's data is restored here, on every computer: the file put back would undo itself. */
		inGroup?: boolean;
		/** Where else, in words. */
		also?: string | null;
		problem?: string;
	} = $props();
	const phone = readPhone();

	type Change = { was: Partial<BackupPlan>; now: Partial<BackupPlan> };
	const send = (set: Partial<BackupPlan>, was: Partial<BackupPlan>) => runAction<Change>('/settings?/backupPlan', { set: JSON.stringify(set), was: JSON.stringify(was) });

	/** Save it and say so. A value that can't be saved stays where it was typed, and the line says why. */
	async function change(set: Partial<BackupPlan>, said: string) {
		const was = Object.fromEntries(Object.keys(set).map((k) => [k, plan[k as keyof BackupPlan]])) as Partial<BackupPlan>;
		const r = await send(set, was);
		if (!r.ok) {
			problem = r.error ?? 'Not saved: ittracks can’t be reached, so backups are as they were. Try again.';
			// Changed on another device: show it as it is there.
			if (r.error?.includes('another device')) await refreshAll();
			return;
		}
		problem = '';
		const { was: before, now } = r.data!;
		showToast(said, async () => {
			const u = await send(before, now);
			await refreshAll();
			return u.ok || (u.error ?? false);
		});
		await refreshAll();
	}

	const next = $derived(nextBackup(plan, last, new Date()));
	const at = (d: Date) => d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
	const nextWords = $derived(next ? ` Next ${next.getTime() <= Date.now() ? 'within a minute' : `around ${at(next)}`}.` : '');
	function folder(e: FocusEvent & { currentTarget: HTMLInputElement }) {
		const v = e.currentTarget.value.trim();
		if (v && v !== plan.folder) change({ folder: v }, `Backups go to ${v} now.`);
	}
	function keep(e: FocusEvent & { currentTarget: HTMLInputElement }) {
		const n = e.currentTarget.valueAsNumber;
		if (n !== plan.keep) change({ keep: n }, `The newest ${n === 1 ? 'copy stays' : `${n} copies stay`}.`);
	}

	let busy = $state(false);
	async function now() {
		if (busy) return;
		busy = true;
		const r = await runAction<{ made: NonNullable<BackupState['ok']> }>('/settings?/backupNow', {});
		busy = false;
		problem = r.ok ? '' : (r.error ?? 'No copy made: ittracks can’t be reached. Try again.');
		if (r.ok) showToast(`Backed up: ${r.data!.made.file}.`);
		await refreshAll();
	}

	const today = localDay(new Date());
	/** The copy whose data is about to be restored. */
	let chosen = $state<string | null>(null);
	/** The desktop app asks first in a dialog of its own, then restarts with the copy. */
	async function restore(c: Copy) {
		if (inGroup) return void (chosen = c.file);
		const r = await runAction<{ result: 'applied' | 'cancelled' }>('/settings?/restoreCopy', { file: c.file });
		problem = r.ok ? '' : (r.error ?? 'The copy was not put back.');
	}
	async function show() {
		const r = await runAction('/settings?/showCopies', {});
		problem = r.ok ? '' : (r.error ?? 'The folder could not be shown.');
	}
	const showLabel = $derived(shell === 'mac' ? 'Show in Finder' : shell === 'windows' ? 'Show in Explorer' : 'Show the folder');
	const every = (c: (typeof BACKUP_EVERY)[number]) => void change({ every: c.hours }, c.hours ? `Backups: ${c.label.toLowerCase()}.` : 'Automatic backups are off. The copies made so far stay.');
</script>

<SheetPart name="How often">
{#if phone.current}<SheetPick label="How often" value={plan.every} options={BACKUP_EVERY.map((c) => ({ value: c.hours, label: c.label }))} onpick={(h) => every(BACKUP_EVERY.find((c) => c.hours === h)!)} />
{:else}
<div class="field">
	<span class="label" id="bk-every">How often</span>
	<div class="chips" role="radiogroup" aria-labelledby="bk-every">
		{#each BACKUP_EVERY as c (c.hours)}
			<label class="toggle"><input type="radio" class="vh" name="bk-every" checked={plan.every === c.hours} onchange={() => every(c)} /><span data-reserve={c.label}>{c.label}</span></label>
		{/each}
	</div>
</div>
{/if}
</SheetPart>
<SheetPart name="Where they go" blocks>
<div class="field">
	<label class="label" for="bk-folder">Folder on {shell ? 'this computer' : 'the server'}</label>
	<p class="field-hint meta" id="bk-folder-h">
		{#if container}The app runs in Docker: <code>/data</code> is the data folder next to docker-compose.yml. Any other folder has to be mounted there first.{:else}A whole path on the computer the app runs on, not on this device.{/if}
	</p>
	<input id="bk-folder" value={plan.folder} spellcheck="false" autocomplete="off" aria-describedby="bk-folder-h" onblur={folder} />
</div>
<div class="field">
	<label class="label" for="bk-keep">Copies to keep</label>
	<input id="bk-keep" type="number" class="w-num" min={KEEP_MIN} max={KEEP_MAX} step="1" value={plan.keep} onblur={keep} />
</div>
</SheetPart>
<SheetPart name="Copies" blocks>
<div class="act-row">
	<span class="status-text meta">{#if last.ok}Newest: <code>{last.ok.file}</code>.{:else}No copy made yet.{/if}{nextWords}</span>
	<button type="button" aria-disabled={busy} onclick={now}>Back up now</button>
</div>
<div class="field">
	{#if !phone.current}<span class="label">Copies</span>{/if}
	{#each copies as c (c.file)}
		<div class="act-row">
			<span class="status-text meta">{copyWords(c, today)}</span>
			<span class="se-more"><MenuButton class="quiet glyph" label="More for {c.file}" menuLabel={c.file} items={[{ label: 'Download', href: `/settings/copies/${c.file}`, download: true }, ...(shell || inGroup ? [{ label: 'Restore', onselect: () => void restore(c) }] : [])]} /></span>
		</div>
		{#if chosen === c.file}<Restore copy={c.file} local={!!shell} {also} bind:problem />{/if}
	{:else}
		<p class="meta muted">No copies yet.</p>
	{/each}
	{#if shell}<div><button type="button" class="quiet" onclick={show}>{showLabel}</button></div>{/if}
</div>
{#if !shell && !inGroup}
	<p class="meta">To put a copy back, stop the app, delete <code>ittracks.db-wal</code> and <code>ittracks.db-shm</code> next to the database, and put the copy in place of <code>ittracks.db</code>.</p>
{/if}
</SheetPart>

<style>
	p {
		margin: 0;
	}
	code {
		overflow-wrap: anywhere;
	}
</style>
