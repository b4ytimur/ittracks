// The model the speech engine reads with: files of some hundred megabytes, fetched once when somebody turns talking on,
// and kept beside the database, where no backup or export takes them along. Each is checked against what it has to be
// before it is used.
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { HearState } from '#lib/talk/hear.ts';
import { connection } from '../db';
import { MODEL, type Model } from './nemotron';
import { library, runs } from './sherpa';

/** Where the files are: beside the database. */
export const modelDir = (m: Model = MODEL) => join(dirname(connection().path), 'speech', m.name);

const there = (dir: string, m: Model) => m.files.every((f) => existsSync(join(dir, f.name)) && statSync(join(dir, f.name)).size === f.bytes);
const sizeOf = (m: Model) => m.files.reduce((n, f) => n + f.bytes, 0);

/** The engine itself doesn't start here, so its files would be fetched for nothing. */
class CantRun extends Error {}

let getting: { got: number; stop: AbortController } | null = null;
let failed = '';

/** Whether speech can be read here, and how far the files are. */
export function hearState(m: Model = MODEL): HearState {
	const total = sizeOf(m);
	if (!library()) return { state: 'none' };
	if (getting) return { state: 'getting', got: getting.got, total };
	if (there(modelDir(m), m)) return { state: 'on', total };
	return { state: 'off', total, ...(failed ? { failed } : {}) };
}

/** Fetches what is missing. It goes on by itself; hearState says how far it is. */
export function getModel(m: Model = MODEL, get: typeof fetch = fetch): Promise<void> {
	if (getting) return Promise.resolve();
	const mine = (getting = { got: 0, stop: new AbortController() });
	failed = '';
	const dir = modelDir(m);
	return (async () => {
		try {
			if (!(await runs())) throw new CantRun();
			mkdirSync(dir, { recursive: true });
			for (const f of m.files) {
				const to = join(dir, f.name);
				if (existsSync(to) && statSync(to).size === f.bytes) {
					mine.got += f.bytes;
					continue;
				}
				const r = await get(f.url, { signal: mine.stop.signal });
				if (!r.ok || !r.body) throw new Error(`${f.name}: HTTP ${r.status}`);
				const part = `${to}.partial`;
				const sum = createHash('sha256');
				await pipeline(
					Readable.fromWeb(r.body as import('node:stream/web').ReadableStream),
					async function* (chunks: AsyncIterable<Uint8Array>) {
						for await (const c of chunks) {
							sum.update(c);
							mine.got += c.length;
							yield c;
						}
					},
					createWriteStream(part),
					{ signal: mine.stop.signal }
				);
				if (sum.digest('hex') !== f.sha256) throw new Error(`${f.name}: not the file it should be`);
				renameSync(part, to);
			}
		} catch (e) {
			if (!mine.stop.signal.aborted) {
				console.error('The speech model could not be fetched', e);
				failed = e instanceof CantRun ? 'What reads speech doesn’t run on this server’s system.' : (e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'There isn’t enough room on the server’s disk.' : 'The download stopped. Is the server online? Try again.';
			}
		} finally {
			if (getting === mine) getting = null;
		}
	})();
}
/** Turns it off: a download stops, and the files are deleted. */
export function dropModel(m: Model = MODEL) {
	getting?.stop.abort();
	getting = null;
	failed = '';
	rmSync(modelDir(m), { recursive: true, force: true });
}
