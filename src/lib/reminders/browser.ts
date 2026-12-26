// This browser's push subscription: whether it is with this server, and saying to the server that it is there.

function keyBytes(base64: string) {
	const b = atob((base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
	return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** Made with this server's key. One made with another's (the data was replaced) reaches nobody. */
export function ours(sub: PushSubscription, vapidKey: string) {
	const key = sub.options.applicationServerKey;
	if (!key) return true;
	const [a, b] = [new Uint8Array(key), keyBytes(vapidKey)];
	return a.length === b.length && a.every((x, i) => x === b[i]);
}

export const make = (reg: ServiceWorkerRegistration, vapidKey: string) => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) });
export const tell = (sub: PushSubscription) => fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub) });
export const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();

/**
 * Logging out ends a device's reminders on the server, and the browser knows nothing of it: signed in again, they go on
 * as they were. Asks nobody anything; a device without reminders has nothing to say.
 */
export async function goOnReminding(vapidKey: string): Promise<void> {
	if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) || Notification.permission !== 'granted') return;
	const sub = await current();
	if (sub && ours(sub, vapidKey)) await tell(sub);
}
