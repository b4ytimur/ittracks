// The focus timer's one clock for the account (lib/focus/clock.ts Held), kept here so every device draws the same one
// from the first paint and follows it while open (focus.svelte.ts). The device that changes it last is the one it runs
// on; a change older than the one kept is turned away with the one kept, which the device then takes. A private habit's
// name and its parts' names are never kept, whatever the device sends.
import { eq } from 'drizzle-orm';
import { db } from './db';
import { focusClock } from './db/schema';
import { readHeld, type Clock, type Held } from '#lib/focus/clock.ts';

/** The clock with a private habit's names left out (it is marked private, so every device scrambles it). */
function nameless(clock: Clock | null, privateIds: ReadonlySet<string>): Clock | null {
	const a = clock?.aim;
	if (!clock || !a || !privateIds.has(a.habitId)) return clock;
	const parts = a.parts ? { ...a.parts, name: '', options: a.parts.options.map((o) => ({ id: o.id, name: '' })) } : a.parts;
	return { ...clock, aim: { ...a, name: '', private: true, ...(parts !== undefined ? { parts } : {}) } };
}

/** The clock kept for the account, or none yet. */
export function readFocusClock(accountId: string, privateIds: ReadonlySet<string>): Held | null {
	const row = db.select().from(focusClock).where(eq(focusClock.accountId, accountId)).get();
	const held = row && readHeld(row);
	return held ? { ...held, clock: nameless(held.clock, privateIds) } : null;
}

/**
 * Keep a device's change, unless the one kept is newer: then it stays, and `ok` is false. Either way the answer is the
 * clock kept now.
 */
export function saveFocusClock(accountId: string, change: Held, privateIds: ReadonlySet<string>): { ok: boolean; held: Held } {
	return db.transaction(() => {
		const kept = readFocusClock(accountId, privateIds);
		if (kept && kept.at > change.at) return { ok: false, held: kept };
		const held = { ...change, clock: nameless(change.clock, privateIds) };
		db.insert(focusClock)
			.values({ accountId, ...held })
			.onConflictDoUpdate({ target: focusClock.accountId, set: { clock: held.clock, device: held.device, kind: held.kind, at: held.at } })
			.run();
		return { ok: true, held };
	});
}

/**
 * A clock as a page gets it while private habits are hidden: a locked habit's aim stays, marked locked, with no name
 * (withhold.ts keeps it, as Today keeps a locked row), so the tab draws its scramble and its time.
 */
export function lockedAim(held: Held | null, locked: ReadonlySet<string>): Held | null {
	const a = held?.clock?.aim;
	if (!held || !a || !locked.has(a.habitId)) return held;
	return { ...held, clock: { ...held.clock!, aim: { ...a, locked: true } as typeof a } };
}
