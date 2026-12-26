// A computer that signs in at a server and whose data goes on there: it joins like any other, which puts the server's
// data in place of its own, and then puts its own back as a change of its own. So every device of the group gets it the
// way it gets a restored backup, and there is one way to join.
import { eq } from 'drizzle-orm';
import { keepBeforeRestore } from '../backups';
import { appActor } from '../core/actor';
import { exportJson, importReplace } from '../core/export';
import { db } from '../db';
import { privateLock } from '../db/schema';

export interface Own {
	data: unknown;
	/** An export says nothing of the passcode of private habits. */
	lock: typeof privateLock.$inferSelect | undefined;
}

/** What a person has here, to put back after joining. */
export const ownOf = (account: string): Own => ({
	data: JSON.parse(JSON.stringify(exportJson(appActor(account)))),
	lock: db.select().from(privateLock).where(eq(privateLock.accountId, account)).get()
});

/** Puts it in place of what the group has, once that is recorded (`startSync`). A copy of what the group had is kept first. */
export async function putBack(account: string, { data, lock }: Own): Promise<void> {
	await keepBeforeRestore();
	importReplace(appActor(account), data);
	db.transaction((tx) => {
		tx.delete(privateLock).where(eq(privateLock.accountId, account)).run();
		if (lock) tx.insert(privateLock).values(lock).run();
	});
}
