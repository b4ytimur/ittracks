// Whether what a page shows is still so. An app on a phone is rarely closed, only left: hours later it still shows what
// it did then, and the next morning yesterday's list, whose Done would count for yesterday. A page with no signal comes
// from this device's copy, which is as old. Pure, so it can be tested; the app's layout asks it and reads anew.
import { todayIn } from '#lib/engine/day.ts';

/** Older than this, what is shown is read anew when someone comes back to it. */
export const OLD_MS = 60_000;

export const isOld = (readAt: number, now = Date.now()) => now - readAt > OLD_MS;

/** The day a list is for has ended, by this device's clock and the hour the day starts. */
export const dayIsOver = (day: string, dayStart: string, now = new Date()) => todayIn(undefined, dayStart, now) > day;
