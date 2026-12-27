<script lang="ts">
	// This device's reminders, and every habit's.
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import { readPhone } from '#lib/wide.ts';
	import DeviceReminders from './DeviceReminders.svelte';
	import { refreshAll } from '$app/navigation';
	import { runAction, showToast } from '#lib/toast.svelte.ts';
	import type { DeviceTarget } from '#lib/reminders/device.ts';

	let {
		device,
		devices,
		reminders,
		problem = $bindable('')
	}: {
		device: DeviceTarget;
		/** Where reminders go: browsers set up, or 1 when they are on for this computer. */
		devices: number;
		/** Every habit with a time or a part of the day. */
		reminders: { id: string; name: string; when: string; remind: boolean }[];
		problem?: string;
	} = $props();
	const phone = readPhone();

	/** The same setting as on the habit's page. */
	async function set(h: (typeof reminders)[number], on: boolean): Promise<boolean> {
		const r = await fetch(`/api/habits/${h.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ set: { remind: on }, was: { remind: !on } }) }).catch(() => null);
		if (!r) problem = 'Not saved: ittracks can’t be reached, so reminders are as they were. Try again.';
		else if (!r.ok) problem = (await r.json().catch(() => ({}))).error ?? 'Not saved.';
		else problem = '';
		if (r) await refreshAll();
		return !!r?.ok;
	}
	async function toggle(h: (typeof reminders)[number]) {
		const on = !h.remind;
		if (await set(h, on)) showToast(on ? `${h.name} reminds you, ${at(h.when)}.` : `${h.name} no longer reminds you.`, () => set({ ...h, remind: on }, !on));
	}
	const at = (w: string) => (/^\d/.test(w) ? `at ${w}` : `when ${w} starts`);
	async function test() {
		const r = await runAction('/settings?/testReminder', {});
		problem = r.ok ? '' : (r.error ?? 'Not sent: ittracks can’t be reached. Try again.');
		if (r.ok) showToast('Test sent.');
	}
</script>

<SheetPart name="On this device" blocks>
<DeviceReminders {device} bind:problem />
{#if devices}
	<div class="act-row">
		<span class="status-text">{device.kind === 'host' ? 'Shows a notification now.' : `${devices} ${devices === 1 ? 'device' : 'devices'} set up.`}</span>
		<button type="button" onclick={test}>Send a test</button>
	</div>
{/if}
</SheetPart>

{#if reminders.length}
	<SheetPart name="Habits">
	<div class="field">
		{#if !phone.current}<span class="label">Habits</span>{/if}
		{#each reminders as h (h.id)}
			<div class="act-row"><span class="status-text"><a href="/habits/{h.id}">{h.name}</a> <span class="meta muted">· {at(h.when)}, {h.remind ? 'on' : 'off'}</span></span><button type="button" class="quiet" aria-label="{h.remind ? 'Turn off' : 'Turn on'} the reminder of {h.name}" onclick={() => toggle(h)}>{h.remind ? 'Turn off' : 'Turn on'}</button></div>
		{/each}
	</div>
	</SheetPart>
{:else}<p class="meta muted">A habit can remind you once it has a time or a part of the day, on its page.</p>{/if}

<style>
	p {
		margin: 0;
	}
</style>
