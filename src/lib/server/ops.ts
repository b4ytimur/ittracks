// A tap whose effect adds up (a +1) carries an id the device made when it was tapped. The outbox sends
// a save again when no answer came, so one tap can arrive twice: the second time it gets the answer
// the first one got, and nothing is applied again. Two taps have two ids, so both count.
import { and, eq, lt } from 'drizzle-orm';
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
