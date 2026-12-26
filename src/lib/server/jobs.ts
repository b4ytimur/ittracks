// The server's timers, started together after boot and stopped together at quit.
import { startReminders } from './reminders';
import { startBackups } from './backups';
import { dropExpiredSessions } from './auth';
import { sweep } from './trash';

/** What goes by itself once its time is over; what can't be deleted now is tried again in a minute. */
const SWEEPS: [what: string, run: () => void][] = [
	// What the trash has held long enough.
	['Deleting for good', () => sweep()],
	['Forgetting old sign-ins', () => dropExpiredSessions()]
];

/** Starts every job. Returns one stop function for all of them. Reminders go out the way the config says (notify.ts). */
export function startJobs(): () => Promise<void> {
	const stops: (() => void | Promise<void>)[] = [];
	stops.push(startReminders());
	stops.push(startBackups());
	const sweepNow = () => {
		for (const [what, run] of SWEEPS)
			try {
				run();
			} catch (e) {
				console.error(`${what} failed`, e);
			}
	};
	sweepNow();
	const sweeper = setInterval(sweepNow, 60_000);
	sweeper.unref?.();
	stops.push(() => clearInterval(sweeper));
	return async () => {
		await Promise.all(stops.map((s) => s()));
	};
}
