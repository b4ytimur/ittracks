// Simulated devices that share a folder or a server, and one time that passes for all of them.
import { SyncError } from '#lib/sync/http-store.ts';
import { parseName } from '#lib/sync/names.ts';
import { TUNING, type BlobStore, type SyncTuning } from '#lib/sync/types.ts';
import { folderSim, type Between } from './folder-sim';
import { ACCOUNT, Crash, deviceId, NEW, OLD, openReplica, START, type CrashPoint, type Replica } from './replica';

const DAY = 24 * 3_600_000;

/** Does something that needs the others' files. Null when they were out of reach. */
export const reach = <T>(run: Promise<T>): Promise<T | null> =>
	run.catch((e) => {
		if (!(e instanceof SyncError && e.why === 'unreachable')) throw e;
		return null;
	});

/** `old`: which of the devices run the version before; none of them, when nobody does. `between`: how files get around. */
/** Old files go soon here, so that devices are often away for too long. */
const tuning: SyncTuning = { ...TUNING, tidy: { after: 2, graceMs: 1_000 } };

export function openGroup(size: number, old: boolean[] = [], between: (devices: number) => Between = folderSim) {
	const folder = between(size);
	/** Ids for databases that find out they are copies. */
	let ids = 0;
	const newDevice = () => deviceId(1000 + ids++);
	const mixed = old.includes(true);
	const latest = mixed ? NEW : undefined;
	const devices = Array.from({ length: size }, (_, i) => openReplica(i, folder.store(i), START, { newDevice, tuning, version: old[i] ? OLD : latest }));
	const skews = devices.map(() => 0);
	const backups: Buffer[] = devices.map((r) => r.image());
	let now = START;
	let tidied = false;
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
		/** Publishes, pulls or keeps a snapshot until the power goes, and starts the app again. */
		async crash(r: Replica, during: 'publish' | 'pull' | 'snapshot' | 'tidy', at: CrashPoint) {
			r.crashAt(at);
			await reach<unknown>(during === 'snapshot' ? r.snapshot() : during === 'tidy' ? group.tidy() : r.engine[during]()).catch((e) => {
				if (!(e instanceof Crash)) throw e;
			});
			r.restart();
		},
		/** The first device removes old files from the store. */
		tidy() {
			tidied = true;
			return devices[0].tidy();
		},
		/** Keeps a copy of a device's database file. */
		backUp: (r: Replica) => void (backups[r.i] = r.image()),
		/** Puts the copy back in place of the database, as if the disk had gone. */
		putBack(r: Replica): Replica {
			r.close();
			folder.putBack(r.i);
			return (devices[r.i] = openReplica(r.i, folder.store(r.i), now + skews[r.i], { newDevice, tuning, version: r.version, image: backups[r.i] }));
		},
		/** A second device from a copy of the first one's disk. Both go on. */
		clone(r: Replica): Replica {
			const i = folder.copy(r.i);
			const twin = openReplica(i, folder.store(i), now + skews[r.i], { newDevice, tuning, version: r.version, image: r.image() });
			devices.push(twin);
			skews.push(skews[r.i]);
			backups.push(r.image());
			return twin;
		},
		/**
		 * A new device in the place of `r`, with data of its own that gives way to the group's. It starts from a
		 * snapshot in the folder as `r` sees it, if there is a whole one.
		 */
		async newcomer(r: Replica): Promise<Replica | null> {
			const i = folder.copy(r.i);
			const store = folder.store(i);
			const made = openReplica(devices.length, store, now + skews[r.i], { newDevice, tuning, version: r.version, joins: true });
			made.sqlite.exec(`UPDATE habit SET name = 'its own'; DELETE FROM task; INSERT INTO area (id, account_id, name) VALUES ('own', '${ACCOUNT}', 'its own'); UPDATE settings SET data = '{"scheme":"dark","units":[{"id":"own"}]}'`);
			if ((await reach(made.join(newDevice()))) !== 'joined') {
				made.close();
				folder.forget(i);
				return null;
			}
			devices.push(made);
			skews.push(skews[r.i]);
			backups.push(made.image());
			return made;
		},
		/** Everyone sends and gets everything, once. Resolves to whether anything moved. */
		async round(): Promise<boolean> {
			let moved = false;
			for (const r of devices) moved = (await r.engine.publish()) > 0 || moved;
			await folder.heal();
			for (const r of devices) {
				const { applied, held, startedOver, stuck } = await r.engine.pull();
				if (held.length || stuck) throw new Error(`Held: ${JSON.stringify(held)} ${stuck}`);
				moved = applied > 0 || startedOver || moved;
			}
			return moved;
		},
		/** The end of a history: time passes the most any clock was ahead, and rounds go on until nothing moves. */
		async rest() {
			folder.calm();
			group.tick(3 * DAY + TUNING.maxFutureMs);
			for (let i = 0; await group.round(); i++) if (i > 2 * devices.length) throw new Error('Never comes to rest');
		},
		/** A device that was away all along: it has the data everyone started from, and sees every file at once. */
		join(): Replica {
			const r = openReplica(devices.length, folder.store(folder.join()), now, { newDevice, tuning, version: latest });
			devices.push(r);
			return r;
		},
		/** For each snapshot there is, a device that starts from it now. Where files have been removed, one may not be enough any more: then they start from the one that is. */
		async fromSnapshots(): Promise<Replica[]> {
			const all = folder.store(folder.join());
			const out: Replica[] = [];
			for (const name of (await all.list('')).filter((n) => parseName(n)!.kind === 'snap')) {
				const only: BlobStore = { ...all, list: async (prefix) => (await all.list(prefix)).filter((n) => tidied || parseName(n)!.kind !== 'snap' || n === name) };
				const r = openReplica(devices.length, only, now, { newDevice, tuning, version: latest, joins: true });
				devices.push(r);
				const how = await r.join(newDevice());
				if (how !== 'joined') throw new Error(`${name}: ${how}`);
				out.push(r);
			}
			return out;
		},
		close: () => devices.forEach((r) => r.close())
	};
	return group;
}
