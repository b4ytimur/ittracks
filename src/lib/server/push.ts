// Web Push: one of the ways reminders go out (notify.ts picks). The server generates its own push
// keys on first start and keeps them in the database, so self-hosters have nothing to set up.
import { randomUUID } from 'node:crypto';
import webpush from 'web-push';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { appValue, pushSubscription } from './db/schema';
import type { PushMessage } from '#lib/host/protocol.ts';

export type { PushMessage };

const KEY = 'vapid';

/**
 * Who a push service can contact about this server's pushes. It has to be a real address: Apple refuses a push whose
 * contact is on localhost or a reserved name such as .invalid (403 BadJwtToken). The project's page says nothing of whose
 * server this is.
 */
const CONTACT = 'https://github.com/b4ytimur/ittracks';

function vapid(): { publicKey: string; privateKey: string } {
	const row = db.select().from(appValue).where(eq(appValue.key, KEY)).get();
	if (row) return JSON.parse(row.value);
	const keys = webpush.generateVAPIDKeys();
	db.insert(appValue).values({ key: KEY, value: JSON.stringify(keys) }).onConflictDoNothing().run();
	return JSON.parse(db.select().from(appValue).where(eq(appValue.key, KEY)).get()!.value);
}

export const publicKey = () => vapid().publicKey;

const browserSubscription = z.object({
	endpoint: z.string().url().max(2000),
	keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) })
});
export type BrowserSubscription = z.infer<typeof browserSubscription>;

/** A browser's subscription as it posted it, or null when it isn't one. */
export const readSubscription = (raw: unknown): BrowserSubscription | null => browserSubscription.safeParse(raw).data ?? null;

/** `signIn`: the one it comes from, so that logging out there ends it. */
export function subscribe(accountId: string, s: BrowserSubscription, signIn: string | null = null) {
	db.insert(pushSubscription)
		.values({ id: randomUUID(), accountId, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, signIn })
		.onConflictDoUpdate({
			target: pushSubscription.endpoint,
			set: { accountId, p256dh: s.keys.p256dh, auth: s.keys.auth, signIn }
		})
		.run();
}

export function unsubscribe(accountId: string, endpoint: string) {
	db.delete(pushSubscription)
		.where(and(eq(pushSubscription.accountId, accountId), eq(pushSubscription.endpoint, endpoint)))
		.run();
}

export function subscriptionCount(accountId: string) {
	return db.select({ id: pushSubscription.id }).from(pushSubscription).where(eq(pushSubscription.accountId, accountId)).all()
		.length;
}

/** Whether a browser is set up that was last heard from on this sign-in. */
export const isSubscribed = (signIn: string) => !!db.select({ id: pushSubscription.id }).from(pushSubscription).where(eq(pushSubscription.signIn, signIn)).get();

/** The accounts with at least one browser set up. */
export const subscribers = () => [...new Set(db.select({ accountId: pushSubscription.accountId }).from(pushSubscription).all().map((r) => r.accountId))];

/** Send to every browser of an account. Browsers that unsubscribed are forgotten. */
export async function sendToAccount(accountId: string, msg: PushMessage): Promise<number> {
	const subs = db.select().from(pushSubscription).where(eq(pushSubscription.accountId, accountId)).all();
	if (!subs.length) return 0;
	const keys = vapid();
	let sent = 0;
	await Promise.all(
		subs.map(async (s) => {
			try {
				await webpush.sendNotification(
					{ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
					JSON.stringify(msg),
					// A reminder is for now: at a lower urgency a phone lying idle gets it only when it next wakes, maybe past its TTL.
					{ vapidDetails: { subject: CONTACT, ...keys }, TTL: 60 * 60, urgency: 'high' }
				);
				sent++;
			} catch (e) {
				const { statusCode: code, body } = e as { statusCode?: number; body?: string };
				if (code === 404 || code === 410) db.delete(pushSubscription).where(eq(pushSubscription.id, s.id)).run();
				// The service's own reason ("BadJwtToken"), and which service; never the endpoint, which is the way to the device.
				else console.warn(`Push refused by ${new URL(s.endpoint).host}:`, code ? `${code} ${String(body ?? '').slice(0, 200)}` : e);
			}
		})
	);
	return sent;
}
