// A tap whose effect adds up (a +1) carries an id the device made when it was tapped. The outbox sends
// a save again when no answer came, so one tap can arrive twice: the second time it gets the answer
// the first one got, and nothing is applied again. Two taps have two ids, so both count.
import { createHash } from 'node:crypto';
import { and, eq, like, lt } from 'drizzle-orm';
import { db } from './db';
import { opApplied } from './db/schema';

/** How long a tap's id is kept: longer than a device keeps saves waiting offline. */
export const OP_KEEP_MS = 90 * 86_400_000;
const OP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Runs `apply` once per op id for this account and keeps its answer. With no op id (an older page,
 * a script) it just runs. An answer of null or undefined applied nothing, so it isn't kept.
 */
export function once<T>(accountId: string, op: string | null | undefined, apply: () => T, now = new Date()): T {
	if (!op || !OP_ID.test(op)) return apply();
	return db.transaction(() => {
		const seen = db.select({ result: opApplied.result }).from(opApplied).where(and(eq(opApplied.id, op), eq(opApplied.accountId, accountId))).get();
		if (seen) return seen.result as T;
		const result = apply();
		if (result !== null && result !== undefined) {
			db.delete(opApplied).where(lt(opApplied.appliedAt, new Date(now.getTime() - OP_KEEP_MS))).run();
			db.insert(opApplied).values({ id: op, accountId, appliedAt: now, result: JSON.parse(JSON.stringify(result)) }).onConflictDoNothing().run();
		}
		return result;
	});
}

/** How long a program can send a request again and get the first answer. */
export const RETRY_KEEP_MS = 86_400_000;
const RETRY = 'retry:';

/**
 * The same for a program (a link, a script, an AI tool) that sends a request again because no answer came: it gives the
 * request an id of its own, and the same request (`what`) with the same key under the same id is answered as the first time,
 * for a day. Another request under that id is run too, so nothing is lost when an id is used twice by mistake. What fails
 * is not kept, so it can be tried again. Without an id every request counts.
 */
export function onceAsked<T>(who: { accountId: string; tokenId: string | null }, id: string | null, what: unknown, apply: () => T, now = new Date()): { result: T; repeated: boolean } {
	if (id === null) return { result: apply(), repeated: false };
	const { accountId, tokenId } = who;
	const key = RETRY + createHash('sha256').update(JSON.stringify([accountId, tokenId, id, what])).digest('hex');
	return db.transaction(() => {
		db.delete(opApplied).where(and(like(opApplied.id, `${RETRY}%`), lt(opApplied.appliedAt, new Date(now.getTime() - RETRY_KEEP_MS)))).run();
		const seen = db.select({ result: opApplied.result }).from(opApplied).where(and(eq(opApplied.id, key), eq(opApplied.accountId, accountId))).get();
		if (seen) return { result: seen.result as T, repeated: true };
		const result = apply();
		db.insert(opApplied).values({ id: key, accountId, appliedAt: now, result: JSON.parse(JSON.stringify(result ?? null)) }).run();
		return { result, repeated: false };
	});
}

/** The answer kept for an op id, or null when it was never applied. */
export function answered<T>(accountId: string, op: string): T | null {
	if (!OP_ID.test(op)) return null;
	return (db.select({ result: opApplied.result }).from(opApplied).where(and(eq(opApplied.id, op), eq(opApplied.accountId, accountId))).get()?.result as T | undefined) ?? null;
}

/** Another answer in place of the one kept for an op id. */
export function reanswer<T>(accountId: string, op: string, result: T): T {
	db.update(opApplied).set({ result: JSON.parse(JSON.stringify(result)) }).where(and(eq(opApplied.id, op), eq(opApplied.accountId, accountId))).run();
	return result;
}
