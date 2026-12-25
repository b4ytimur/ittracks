// Files kept in a folder on disk. A file is written beside the others and renamed into place, so a
// reader, or a sync client watching the folder, sees all of it or none.
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { BlobStore } from '#lib/sync/types.ts';
import { parseSegmentName } from '#lib/sync/names.ts';

/** Files not in place yet. Its name is in no grammar, so no reader takes one for data. */
const STAGING = '.staging';

/** Has a folder's names survive a power cut. Windows can't open a folder to ask, and doesn't need to be asked. */
async function syncFolder(dir: string) {
	const f = await open(dir, 'r').catch(() => null);
	await f?.sync().catch(() => {});
	await f?.close();
}

/** `folder` is the group's own. */
export function folderStore(folder: string): BlobStore {
	const root = resolve(folder);
	/** Only names of the grammar become paths, so none can lead out of the folder. */
	const pathOf = (name: string) => {
		if (!parseSegmentName(name)) throw new Error(`Not a sync file: ${name}`);
		return join(root, ...name.split('/'));
	};
	async function* walk(dir: string, prefix: string): AsyncGenerator<string> {
		let entries;
		try {
			entries = await readdir(dir, { withFileTypes: true });
		} catch (e) {
			// Nothing there yet, or it went while we were reading.
			if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
			throw e;
		}
		for (const e of entries) {
			if (e.isDirectory() && e.name !== STAGING) yield* walk(join(dir, e.name), `${prefix}${e.name}/`);
			else if (e.isFile()) yield `${prefix}${e.name}`;
		}
	}
	return {
		async list(prefix) {
			const out: string[] = [];
			for await (const name of walk(root, '')) if (name.startsWith(prefix) && parseSegmentName(name)) out.push(name);
			return out;
		},
		async get(name) {
			try {
				return new Uint8Array(await readFile(pathOf(name)));
			} catch (e) {
				if ((e as NodeJS.ErrnoException).code) return 'unavailable';
				throw e;
			}
		},
		async put(name, bytes) {
			const to = pathOf(name);
			// The name holds the content's hash, so a file of the same length is this one.
			if ((await stat(to).catch(() => null))?.size === bytes.length) return;
			await mkdir(dirname(to), { recursive: true });
			await mkdir(join(root, STAGING), { recursive: true });
			const part = join(root, STAGING, `${randomUUID()}.tmp`);
			try {
				const f = await open(part, 'wx');
				try {
					await f.writeFile(bytes);
					await f.sync();
				} finally {
					await f.close();
				}
				await rename(part, to);
				// The writer forgets a file once it is put, so it has to be there for good, and its folders too.
				for (let dir = dirname(to); dir.length >= root.length; dir = dirname(dir)) await syncFolder(dir);
			} catch (e) {
				await rm(part, { force: true });
				throw e;
			}
		},
		remove: (name) => rm(pathOf(name), { force: true })
	};
}
