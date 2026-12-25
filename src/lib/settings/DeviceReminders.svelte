<script lang="ts">
	// Whether this device gets reminders, and the way to change it: on a habit's Reminder line and in
	// Settings. A browser subscribes to Web Push; the desktop app has one switch for this computer.
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { showToast } from '#lib/toast.svelte.ts';
	import type { DeviceTarget } from '#lib/reminders/device.ts';

	let { device, problem = $bindable('') }: { device: DeviceTarget; problem?: string } = $props();

	type PushState = 'unsupported' | 'off' | 'on' | 'denied' | 'busy';
	let push = $state<PushState>('busy');
	const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

	onMount(async () => {
		if (device.kind === 'host') return;
		if (!supported()) return (push = 'unsupported');
		if (Notification.permission === 'denied') return (push = 'denied');
		const reg = await navigator.serviceWorker.getRegistration();
		const sub = await reg?.pushManager.getSubscription();
		push = sub && ours(sub, device.vapidKey) ? 'on' : 'off';
		// Told again each time: a server put back from a copy made before this device was added doesn't know it.
		if (sub && push === 'on') await tell(sub).catch(() => null);
	});

	/** Made with this server's key. One made with another's (the data was replaced) reaches nobody. */
	function ours(sub: PushSubscription, vapidKey: string) {
		const key = sub.options.applicationServerKey;
		if (!key) return true;
		const [a, b] = [new Uint8Array(key), keyBytes(vapidKey)];
		return a.length === b.length && a.every((x, i) => x === b[i]);
	}
	const tell = (sub: PushSubscription) => fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub) });

	function keyBytes(base64: string) {
		const b = atob((base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
		return Uint8Array.from(b, (c) => c.charCodeAt(0));
	}
	async function enable() {
		if (device.kind === 'host') return setHost(true);
		problem = '';
		push = 'busy';
		try {
			const allowed = await Notification.requestPermission();
			// Closed without an answer ('default') can be asked again; only a no is blocked.
			if (allowed !== 'granted') return (push = allowed === 'denied' ? 'denied' : 'off');
			const reg = await navigator.serviceWorker.ready;
			// A browser keeps one subscription, and refuses a second with another key: one of another server's goes first.
			const old = await reg.pushManager.getSubscription();
			if (old && !ours(old, device.vapidKey)) await old.unsubscribe();
			const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(device.vapidKey) });
			if (!(await tell(sub)).ok) throw new Error();
			push = 'on';
			showToast('Reminders are on for this device.', disable);
			await refreshAll();
		} catch {
			push = 'off';
			problem = 'Could not turn on reminders in this browser.';
		}
	}
	async function disable() {
		if (device.kind === 'host') return setHost(false);
		push = 'busy';
		const reg = await navigator.serviceWorker.getRegistration();
		const sub = await reg?.pushManager.getSubscription();
		if (sub) {
			await fetch('/api/push', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => null);
			await sub.unsubscribe();
		}
		push = 'off';
		await refreshAll();
	}

	/** The desktop app: one switch for this computer, kept on the server. */
	let hostBusy = $state(false);
	async function setHost(on: boolean) {
		problem = '';
		hostBusy = true;
		const r = await fetch('/api/push', { method: on ? 'POST' : 'DELETE', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
		hostBusy = false;
		if (!r?.ok) {
			problem = on ? 'Could not turn on reminders.' : 'Could not turn off reminders.';
			return;
		}
		await refreshAll();
		if (on) showToast('Reminders are on for this computer.', () => setHost(false));
	}
</script>

{#if device.kind === 'host'}
	<div class="act-row">
		<span class="status-text" role="status">{device.on ? 'On for this computer, while ittracks runs.' : 'Off for this computer.'}</span>
		<button type="button" aria-disabled={hostBusy} onclick={() => !hostBusy && setHost(!device.on)}>{device.on ? 'Turn off' : 'Turn on'}</button>
	</div>
	{#if device.on && device.os === 'mac'}
		<p class="field-hint meta">On a Mac, also turn on Allow notifications for ittracks in System Settings › Notifications. ittracks can't see whether it is on, so send a test to check.</p>
	{/if}
{:else if push === 'unsupported'}
	<p class="status-text">This browser can't receive reminders. On iPhone and iPad, add ittracks to your Home Screen first (Share, then Add to Home Screen) and open it from there.</p>
{:else if push === 'denied'}
	<p class="status-text">Notifications are blocked for this site. Allow them in your browser's settings for this site, then come back.</p>
{:else}
	<div class="act-row">
		<span class="status-text" role="status">{push === 'on' ? 'On for this device.' : push === 'busy' ? 'Checking…' : 'Off for this device.'}</span>
		{#if push !== 'busy'}<button type="button" onclick={push === 'on' ? disable : enable}>{push === 'on' ? 'Turn off' : 'Turn on'}</button>{/if}
	</div>
{/if}

<style>
	p {
		margin: 0;
	}
</style>
