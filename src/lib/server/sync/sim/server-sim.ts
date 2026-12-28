// A server that keeps the group's files, over a network as phones and trains have it: what is asked never gets there,
// gets there and the answer doesn't come back, gets there twice, or gets there long after it was given up. The first
// device is the server itself, which reads and writes its files without any of that.
import { plainCodec } from '#lib/sync/codec.ts';
import { FILES_PATH, httpStore } from '#lib/sync/http-store.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { memoryStore } from '#lib/sync/memory-store.ts';
import { serveFiles } from '#lib/sync/serve.ts';
import { writtenOnce, type Between } from './folder-sim';
import { GROUP } from './world';

const FATES = ['lost', 'unanswered', 'twice', 'late'] as const;

export function serverSim(devices: number): Between {
	const kept = memoryStore();
	/** Every file that ever got here. */
	const came = new Set<string>();
	const files = { ...kept, put: (name: string, bytes: Uint8Array) => (came.add(name), kept.put(name, bytes)) };
	const { check } = createSyncLog({ store: files, codec: plainCodec, group: GROUP });
	/** What becomes of the next things asked. After these the network is fine. */
	const fates: (typeof FATES)[number][] = [];
	const late: (() => Promise<unknown>)[] = [];
	const network: typeof fetch = async (url, init) => {
		const ask = () => {
			const request = new Request(url as string, init);
			const name = new URL(request.url).pathname.slice(FILES_PATH.length + 1);
			// Whose key it is has its own tests: here a database that takes a new id has it at once.
			return serveFiles({ store: files, own: () => true, check }, request, name);
		};
		const fate = fates.shift();
		if (fate === 'late') late.push(ask);
		if (fate === 'twice' || fate === 'unanswered') await ask();
		if (fate && fate !== 'twice') throw new TypeError('fetch failed');
		return ask();
	};
	/** By device: whether it is the server. */
	const own = Array.from({ length: devices }, (_, i) => i === 0);
	const { wrote, forgot } = writtenOnce();
	const arrive = (n: number) => late.splice(n % late.length, 1)[0]();
	return {
		store(i) {
			const store = own[i] ? files : httpStore({ url: 'https://habits.example.org', key: 'its key', fetch: network });
			return { ...store, put: (name, bytes) => (wrote(i, name, bytes), store.put(name, bytes)) };
		},
		async deliver(n, how = 'here') {
			if (how !== 'here' || !late.length) fates.push(FATES[n % FATES.length]);
			else await arrive(n);
		},
		evict: (_, n) => void fates.push(FATES[n % FATES.length], 'lost'),
		calm: () => void (fates.length = 0),
		async heal() {
			fates.length = 0;
			while (late.length) await arrive(0);
		},
		copy: (i) => own.push(own[i]) - 1,
		forget: () => void own.pop(),
		join: () => own.push(false) - 1,
		// What it sent and never got here can't be known from anywhere, and does no harm.
		putBack: (i) => forgot(i, came)
	};
}
