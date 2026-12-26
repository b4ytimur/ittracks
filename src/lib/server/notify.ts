// How reminders reach a person, behind one interface: Web Push to the browsers an account set up
// (a server), or the desktop app's own notifications (the host). The reminder loop and Settings
// talk to a Notifier and never to a transport, so the config picks one and nothing else changes.
import { eq } from 'drizzle-orm';
import { db } from './db';
import { appValue } from './db/schema';
import { getConfig } from './config';
import { isSubscribed, publicKey, sendToAccount, subscribe, subscriptionCount, subscribers, unsubscribe, readSubscription } from './push';
import { hostPort, type HostPort, type PushMessage } from '#lib/host/protocol.ts';
import type { DeviceTarget } from '#lib/reminders/device.ts';

export interface Notifier {
	/** The accounts with at least one place to send to. */
	recipients(): string[];
	/** How many places an account's reminders go to: its browsers, or this computer (0 or 1). */
	targets(accountId: string): number;
	/** Sends to every place an account set up; resolves with how many it reached. */
	send(accountId: string, msg: PushMessage): Promise<number>;
	/** Makes the device asking a place to send to, for as long as it stays signed in there (`signIn`). Returns why it can't, or ''. */
	add(accountId: string, target: unknown, signIn?: string | null): string;
	/** Stops sending to the device asking. */
	remove(accountId: string, target: unknown): void;
	/** Tells whoever hosts the server what reminders need from it; run once the jobs start. */
	start(): void;
}

/** Web Push: today's browsers and their subscriptions. */
export function webpushNotifier(): Notifier {
	return {
		recipients: subscribers,
		targets: subscriptionCount,
		send: sendToAccount,
		add(accountId, target, signIn) {
			const s = readSubscription(target);
			if (!s) return 'Not a push subscription';
			subscribe(accountId, s, signIn);
			return '';
		},
		remove(accountId, target) {
			const endpoint = (target as { endpoint?: unknown } | null)?.endpoint;
			if (typeof endpoint === 'string') unsubscribe(accountId, endpoint);
		},
		start() {}
	};
}

/** The app_value key that says reminders are on for this computer, holding the account that turned them on. */
export const HOST_REMINDERS = 'host-reminders';

/**
 * The desktop app's notifications. One switch for this computer; each reminder goes to the shell
 * as a `notify` message, and while the switch is on the shell keeps running with no window open.
 * Without a shell (the desktop preset run on its own) nothing is sent.
 */
export function hostNotifier(port: HostPort | null): Notifier {
	const owner = () => db.select().from(appValue).where(eq(appValue.key, HOST_REMINDERS)).get()?.value ?? null;
	const tell = () => port?.send({ type: 'keepAlive', reasons: owner() ? ['reminders'] : [] });
	return {
		recipients: () => {
			const a = owner();
			return a ? [a] : [];
		},
		targets: (accountId) => (owner() === accountId ? 1 : 0),
		async send(accountId, msg) {
			if (!port || owner() !== accountId) return 0;
			port.send({ type: 'notify', msg });
			return 1;
		},
		add(accountId) {
			db.insert(appValue).values({ key: HOST_REMINDERS, value: accountId }).onConflictDoUpdate({ target: appValue.key, set: { value: accountId } }).run();
			tell();
			return '';
		},
		remove(accountId) {
			if (owner() === accountId) db.delete(appValue).where(eq(appValue.key, HOST_REMINDERS)).run();
			tell();
		},
		start: tell
	};
}

/** The notifier the config asks for. Each holds no state of its own, so a new one each time is the same one. */
export const notifier = (): Notifier => (getConfig().notify === 'host' ? hostNotifier(hostPort()) : webpushNotifier());

/** The OS this server runs on, as pages name it. */
export const osName = (): 'mac' | 'windows' | 'linux' => (process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux');

/** The key a browser says with where its reminders go (#lib/reminders/browser.ts), while none is known for this sign-in; null otherwise. */
export const unheardOf = (signIn: string): string | null => (getConfig().notify === 'webpush' && !isSubscribed(signIn) ? publicKey() : null);

/** What a page needs to switch reminders on for the device it runs on. */
export function deviceTarget(accountId: string): DeviceTarget {
	if (getConfig().notify === 'webpush') return { kind: 'webpush', vapidKey: publicKey() };
	return { kind: 'host', on: notifier().targets(accountId) > 0, os: osName() };
}
