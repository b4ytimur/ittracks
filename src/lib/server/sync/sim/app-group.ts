// A few devices with the whole app that share a folder or a server: steps done on them, and whether they agree.
import { expect, vi } from 'vitest';
import { MONDAY, openApp, type AppCopy } from './app-copy';
import { folderSim } from './folder-sim';
import { serverSim } from './server-sim';

const HOUR = 3_600_000;

/** What happens between the things people do. `sync`: everyone sends and gets everything. `newcomer`: a new device starts from what this one shares. */
export type Between = { k: 'publish' } | { k: 'pull' } | { k: 'newcomer' } | { k: 'deliver'; n: number } | { k: 'pass'; hours: number } | { k: 'sync' };
/** `r`: on which device. */
export type Step<A> = { r: number } & (A | Between);

export interface Parts<A, S> {
	/** The first device keeps the files, and removes the old ones whenever a file would be under way. */
	server?: boolean;
	/** Does one thing on a device, as a person would. `open` is Today being opened. */
	act(a: AppCopy, op: A): void;
	/** Everything a device shows, Today opened first. */
	shown(a: AppCopy): S;
	/** What Today doesn't write again on a device where it is open. */
	rows?(a: AppCopy): unknown;
	/** Opening Today may have something to say to the others, once everything is here. */
	speaks?: boolean;
}

export function openAppGroup<A extends { k: string }, S>(size: number, { server = false, act, shown, rows = () => null, speaks = false }: Parts<A, S>) {
	vi.setSystemTime(MONDAY);
	const folder = (server ? serverSim : folderSim)(size);
	const apps = Array.from({ length: size }, (_, i) => openApp(i, folder.store(i)));
	/** Devices with Today open since the last thing done on them. */
	const live = new Set<AppCopy>();
	const pass = (ms: number) => {
		const day = apps[0].today();
		vi.setSystemTime(Date.now() + ms);
		for (const a of apps) a.setClock(Date.now());
		if (apps[0].today() !== day) live.clear();
	};
	const newcomer = async (from: AppCopy) => {
		if (apps.length > size) return;
		await from.snapshot();
		const made = openApp(apps.length, folder.store(folder.copy(apps.indexOf(from))), { joins: true });
		made.setClock(Date.now());
		expect(await made.join()).toBe('joined');
		apps.push(made);
	};
	const step = async (planned: Step<A>) => {
		const op = { ...planned, r: planned.r % apps.length } as { r: number } & Between;
		pass(60_000);
		if (op.k === 'pass') pass(op.hours * HOUR);
		else if (op.k === 'deliver') await (server ? apps[0].tidy() : folder.deliver(op.n));
		else if (op.k === 'sync') await rest();
		else if (op.k === 'newcomer') await newcomer(apps[op.r]);
		else if (op.k === 'publish' || op.k === 'pull') await apps[op.r].engine[op.k]();
		else {
			act(apps[planned.r % apps.length], planned as unknown as A);
			live[planned.k === 'open' ? 'add' : 'delete'](apps[planned.r % apps.length]);
		}
	};
	/** Everyone sends and gets everything until nothing moves. */
	const rest = async () => {
		for (let i = 0, moved = true; moved; i++) {
			if (i > 3 * apps.length) throw new Error('Never comes to rest');
			moved = false;
			for (const a of apps) moved = (await a.engine.publish()) > 0 || moved;
			await folder.heal();
			for (const a of apps) {
				const { applied, held, startedOver, stuck } = await a.engine.pull();
				expect([held, stuck]).toEqual([[], null]);
				moved = applied > 0 || startedOver || moved;
				// Its days are now as another device had them, up to when that one was last opened.
				if (startedOver) live.delete(a);
			}
		}
	};
	/** Once at rest every device shows the same, has said all there is to say, and left nothing to work out where Today was open. */
	const agree = async (): Promise<S> => {
		await rest();
		if (speaks) {
			apps.forEach(shown);
			await rest();
		}
		const before = [...live].map(rows);
		const [first, ...others] = apps.map(shown);
		for (const o of others) expect(o).toEqual(first);
		expect([...live].map(rows)).toEqual(before);
		for (const a of apps) expect(await a.engine.publish()).toBe(0);
		return first;
	};
	return { apps, step, agree, close: () => apps.forEach((a) => a.close()) };
}
