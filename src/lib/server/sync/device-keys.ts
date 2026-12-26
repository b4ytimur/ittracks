// The keys of the computers that sync through this server: one each, made when it signs in, shown to nobody and good
// for its sync files only. Like every key here, the database keeps only its hash.
import { randomBytes, randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { hashKey, TOUCH_MS } from '../core/tokens';
import { db } from '../db';
import { deviceKey } from '../db/schema';

/** Told apart at sight from a key for other apps (`itk_`), which opens nothing here. */
const PREFIX = 'itd_';

export interface Computer {
	id: string;
	accountId: string;
	name: string;
	devices: string[];
	createdAt: Date;
	lastUsedAt: Date | null;
}
const computerOf = ({ hash: _, ...row }: typeof deviceKey.$inferSelect): Computer => row;

export const computers = (): Computer[] => db.select().from(deviceKey).orderBy(asc(deviceKey.createdAt)).all().map(computerOf);

/** A key for a computer. Returned once, for that computer to keep. */
export function addComputer(accountId: string, name: string): string {
	const secret = PREFIX + randomBytes(32).toString('base64url');
	db.insert(deviceKey).values({ id: randomUUID(), accountId, name: name.trim().slice(0, 60) || 'A computer', hash: hashKey(secret), devices: [] }).run();
	return secret;
}

/** Its key is good for nothing from now on. */
export const removeComputer = (id: string) => db.delete(deviceKey).where(eq(deviceKey.id, id)).run().changes > 0;

/** Lets go of a device's id: the next key that writes under it has it. For a computer that signs in again, and so has a new key. */
export function freeDevice(device: string) {
	for (const { id, devices } of computers()) if (devices.includes(device)) db.update(deviceKey).set({ devices: devices.filter((d) => d !== device) }).where(eq(deviceKey.id, id)).run();
}

/** The computer that sent this request, by its key; null for any other key, and for one taken away. */
export function computerFrom(request: Request, now = Date.now()): Computer | null {
	const secret = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
	if (!secret?.startsWith(PREFIX) || secret.length > 200) return null;
	const row = db.select().from(deviceKey).where(eq(deviceKey.hash, hashKey(secret))).get();
	if (row && (!row.lastUsedAt || now - row.lastUsedAt.getTime() > TOUCH_MS)) db.update(deviceKey).set({ lastUsedAt: new Date(now) }).where(eq(deviceKey.id, row.id)).run();
	return row ? computerOf(row) : null;
}

/**
 * Whether a computer may write as this device. An id is its own from the first time it does: a database that finds out
 * it is a copy takes a new one, and goes on with the same key. `self`: this server's own, which no computer has.
 */
export function mayWriteAs({ id }: Computer, device: string, self: string): boolean {
	if (device === self) return false;
	const all = computers();
	const owner = all.find((c) => c.devices.includes(device));
	if (owner) return owner.id === id;
	const own = all.find((c) => c.id === id);
	if (!own) return false;
	db.update(deviceKey).set({ devices: [...own.devices, device] }).where(eq(deviceKey.id, id)).run();
	return true;
}
