// Simulated devices that share a folder, and one time that passes for all of them.
import { TUNING } from '#lib/sync/types.ts';
import { folderSim } from './folder-sim';
import { Crash, openReplica, START, type CrashPoint, type Replica } from './replica';

const DAY = 24 * 3_600_000;

export function openGroup(size: number) {
	const folder = folderSim(size);
	const devices = Array.from({ length: size }, (_, i) => openReplica(i, folder.store(i)));
	const skews = devices.map(() => 0);
	let now = START;
	const turnClocks = () => devices.forEach((r, i) => r.setClock(now + (skews[i] ?? 0)));
	const group = {
		folder,
		devices,
		tick(ms: number) {
			now += ms;
			turnClocks();
		},
		/** Sets one device's clock wrong by `ms`. */
		skew(i: number, ms: number) {
			skews[i] = ms;
			turnClocks();
		},
		/** Publishes or pulls until the power goes, and starts the app again. */
		async crash(r: Replica, during: 'publish' | 'pull', at: CrashPoint) {
			r.crashAt(at);
			await r.engine[during]().catch((e) => {
				if (!(e instanceof Crash)) throw e;
			});
			r.restart();
		},
		/** Everyone sends and gets everything, once. Resolves to whether anything moved. */
		async round(): Promise<boolean> {
			let moved = false;
			for (const r of devices) moved = (await r.engine.publish()) > 0 || moved;
			folder.heal();
			for (const r of devices) {
				const { applied, held } = await r.engine.pull();
				if (held.length) throw new Error(`Held: ${JSON.stringify(held)}`);
				moved = applied > 0 || moved;
			}
			return moved;
		},
		/** The end of a history: time passes the most any clock was ahead, and rounds go on until nothing moves. */
		async rest() {
			group.tick(3 * DAY + TUNING.maxFutureMs);
			for (let i = 0; await group.round(); i++) if (i > 2 * devices.length) throw new Error('Never comes to rest');
		},
		/** A device that was away all along: it has the data everyone started from, and sees every file at once. */
		join(): Replica {
			const r = openReplica(devices.length, folder.store(folder.join()), now);
			devices.push(r);
			return r;
		},
		close: () => devices.forEach((r) => r.close())
	};
	return group;
}
