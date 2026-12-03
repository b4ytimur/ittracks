// The server's timers, started together after boot and stopped together at quit.
import type { ServerConfig } from './config-schema';
import { startReminders } from './push';
import { startBackups } from './backups';
import { sweep } from './trash';

/** Starts every job the config asks for. Returns one stop function for all of them. */
export function startJobs(cfg: ServerConfig): () => Promise<void> {
	const stops: (() => void | Promise<void>)[] = [];
	if (cfg.notify === 'webpush') stops.push(startReminders());
	stops.push(startBackups());
	// Deleting for good what the trash has held long enough; what can't be deleted now is tried again in a minute.
	const sweepNow = () => {
		try {
			sweep();
		} catch (e) {
			console.error('Deleting for good failed', e);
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
