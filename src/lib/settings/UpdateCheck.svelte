<script lang="ts">
	// Whether the desktop app asks GitHub for the newest release. The server keeps the switch and
	// tells the app, which reads it before each check.
	import { refreshAll } from '$app/navigation';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';

	let { on, problem = $bindable('') }: { on: boolean; problem?: string } = $props();

	async function set(next: boolean) {
		problem = '';
		const r = await runAction('/settings?/updateCheck', { on: String(next) });
		if (!r.ok) return void (problem = r.error ?? 'Not saved. Is ittracks still running?');
		showToast(next ? 'ittracks checks for updates.' : 'ittracks no longer checks for updates.', undoWith('/settings?/updateCheck', { on: String(!next) }));
		await refreshAll();
	}
</script>

<label class="check"><input type="checkbox" class="pick" checked={on} onchange={(e) => set(e.currentTarget.checked)} /> Check GitHub for a new version</label>
