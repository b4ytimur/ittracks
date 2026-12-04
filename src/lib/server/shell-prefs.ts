// What Settings sets for the desktop shell itself: for now, whether it checks GitHub for updates.
// Kept in app_value, because it belongs to this computer and not to an account's data (no export
// carries it), and sent to the shell at every start and on every change, so the shell never asks.
import { eq } from 'drizzle-orm';
import { db } from './db';
import { appValue } from './db/schema';
import { hostPort, type HostPort } from '#lib/host/protocol.ts';

const UPDATE_CHECK = 'update-check';

/** Whether the shell checks for updates: on unless switched off. */
export const updateCheckOn = () => db.select().from(appValue).where(eq(appValue.key, UPDATE_CHECK)).get()?.value !== 'off';

/** Tells the shell what it should do. Without a shell (Docker, tests) nothing is sent. */
export const tellShell = (port: HostPort | null = hostPort()) => port?.send({ type: 'prefs', checkUpdates: updateCheckOn() });

export function setUpdateCheck(on: boolean, port: HostPort | null = hostPort()) {
	if (on) db.delete(appValue).where(eq(appValue.key, UPDATE_CHECK)).run();
	else db.insert(appValue).values({ key: UPDATE_CHECK, value: 'off' }).onConflictDoUpdate({ target: appValue.key, set: { value: 'off' } }).run();
	tellShell(port);
}
