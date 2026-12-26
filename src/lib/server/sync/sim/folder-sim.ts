// A shared folder as sync services really behave: each device sees its own copy, and a file one of them
// writes reaches the others later, in any order, more than once, cut short, or listed before it can be read.
import { parseName } from '#lib/sync/names.ts';
import type { BlobStore } from '#lib/sync/types.ts';

type Copy = { bytes: Uint8Array; state: 'here' | 'evicted' | 'cut' };

export function folderSim(devices: number) {
	const views = Array.from({ length: devices }, () => new Map<string, Copy>());
	/** Written, and not yet at every device. */
	const under: { to: number; name: string; bytes: Uint8Array }[] = [];
	/** By device, what it wrote. */
	const wrote = new Map<number, Map<string, Uint8Array>>();
	const arrive = (at: number, how: Copy['state'] = 'here') => {
		const [d] = under.splice(at, 1);
		views[d.to].set(d.name, { bytes: d.bytes, state: how });
		return d;
	};
	return {
		store: (i: number): BlobStore => ({
			list: async (prefix) => [...views[i].keys()].filter((n) => n.startsWith(prefix)),
			get: async (name) => {
				const c = views[i].get(name);
				if (!c || c.state === 'evicted') return 'unavailable';
				return c.state === 'cut' ? c.bytes.slice(0, Math.floor(c.bytes.length / 2)) : c.bytes.slice();
			},
			put: async (name, bytes) => {
				// A file never changes once written, and a device numbers each segment of its own once.
				const own = wrote.get(i) ?? new Map<string, Uint8Array>();
				const number = (n: string) => (parseName(n)!.kind === 'seg' ? n.split('-')[0] : n);
				const same = [...own].find(([n]) => number(n) === number(name));
				if (same && (same[0] !== name || Buffer.compare(same[1], bytes))) throw new Error(`${name} was written after ${same[0]}`);
				wrote.set(i, own.set(name, bytes));
				views[i].set(name, { bytes, state: 'here' });
				views.forEach((_, to) => to !== i && under.push({ to, name, bytes }));
			},
			remove: async (name) => void views[i].delete(name)
		}),
		/** One file reaches one device, picked by `n`. */
		deliver(n: number, how: Copy['state'] = 'here') {
			if (under.length) arrive(n % under.length, how);
		},
		/** A file that was here can't be read for now. */
		evict(i: number, n: number) {
			const c = [...views[i].values()][n % Math.max(1, views[i].size)];
			if (c) c.state = 'evicted';
		},
		/** Everything arrives and can be read. */
		heal() {
			while (under.length) arrive(0);
			for (const v of views) for (const c of v.values()) c.state = 'here';
		},
		/** A copy of a device: it sees what that one sees, and gets what is on its way there. */
		copy(i: number): number {
			views.push(new Map([...views[i]].map(([name, c]) => [name, { ...c }])));
			under.push(...under.filter((d) => d.to === i).map((d) => ({ ...d, to: views.length - 1 })));
			return views.length - 1;
		},
		/** The last one that came is not there after all. */
		forget(i: number) {
			if (i !== views.length - 1) throw new Error('Only the last one');
			views.pop();
			for (let n = under.length - 1; n >= 0; n--) if (under[n].to === i) under.splice(n, 1);
		},
		/** A device that joins now and sees every file. */
		join(): number {
			views.push(new Map(views.flatMap((v) => [...v])));
			return views.length - 1;
		}
	};
}
