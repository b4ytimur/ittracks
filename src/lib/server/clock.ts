// What day and time it is, as a page is worked out for: the real one, but for a day drawn ahead (rehearse.ts), which is
// read as if it had begun. Whatever a page shows of "today" or "now" asks here.
import { timeIn, todayIn } from '#lib/engine/day.ts';

let ahead: { date: string; time: string } | null = null;

/** The user's day, in a time zone. */
export const dayNow = (zone: string | undefined, dayStart: string): string => ahead?.date ?? todayIn(zone, dayStart);
/** The time there, as HH:MM. */
export const timeNow = (zone: string | undefined): string => ahead?.time ?? timeIn(zone);

/** Runs `run` as if a day had just begun. `run` must not wait for anything, or other requests would read that day too. */
export function at<T>(date: string, dayStart: string, run: () => T): T {
	const was = ahead;
	ahead = { date, time: dayStart };
	try {
		return run();
	} finally {
		ahead = was;
	}
}
