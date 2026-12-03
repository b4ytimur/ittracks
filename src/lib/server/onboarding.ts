// The first-run greeting: shown until it is put away, once per database (it belongs to this
// install, not to an account's data, so it lives in app_value and no export carries it).
import { eq } from 'drizzle-orm';
import { db } from './db';
import { appValue } from './db/schema';
import { getConfig } from './config';

const KEY = 'onboarded';

/** Whether the first-run greeting shows: the config asks for one, and it hasn't been put away. */
export const showFirstRun = () => getConfig().onboarding !== null && !db.select().from(appValue).where(eq(appValue.key, KEY)).get();

/** Puts the greeting away for good. */
export function finishFirstRun() {
	db.insert(appValue).values({ key: KEY, value: new Date().toISOString() }).onConflictDoNothing().run();
}
