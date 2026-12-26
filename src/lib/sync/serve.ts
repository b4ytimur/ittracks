// Files kept by a server, as it answers for them to one computer. http-store.ts is the half that asks. It
// looks at names and never at what is in a file, so a server passes on what a newer version wrote.
import { parseName, type FileName } from './names';
import { sha256 } from './sha256';
import { TUNING, type BlobStore } from './types';

export interface Serving {
	store: BlobStore;
	/** Whether who asks may write as this device. Everyone in the group reads everything, and writes and removes only its own. */
	own: (device: string) => boolean;
	/** Whether these bytes are the file this name says. */
	check: (name: FileName, bytes: Uint8Array) => Promise<boolean>;
	/** A file came in. */
	came?: () => void;
	maxBytes?: number;
}

const say = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
/** A no, with the word for it that the device's half gives on (`SyncError`). */
export const refusal = (status: number, code: string) => say(status, { code });

/** Null when it is longer than `max`, whatever its header says. */
async function bodyOf(request: Request, max: number): Promise<Uint8Array | null> {
	const parts: Uint8Array[] = [];
	let size = 0;
	if (Number(request.headers.get('content-length') ?? 0) > max) return null;
	const reader = request.body?.getReader();
	for (let r = await reader?.read(); r && !r.done; r = await reader!.read()) {
		size += r.value.length;
		if (size > max) {
			await reader!.cancel();
			return null;
		}
		parts.push(r.value);
	}
	const out = new Uint8Array(size);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

/** The names of the files, or only that they are the ones it has already: a computer asks every few seconds, and mostly nothing is new. */
async function listOf(store: BlobStore, request: Request): Promise<Response> {
	const names = (await store.list(new URL(request.url).searchParams.get('prefix') ?? '')).sort();
	const etag = `"${await sha256(names.join('\n'))}"`;
	// What passes the answer on may have marked the tag as its own version of it.
	const same = request.headers.get('if-none-match')?.replace(/^W\//, '') === etag;
	const answer = same ? new Response(null, { status: 304, headers: { 'cache-control': 'no-store' } }) : say(200, { names });
	answer.headers.set('etag', etag);
	return answer;
}

/** `name`: the file asked for, '' for the list of them. */
export async function serveFiles({ store, own, check, came, maxBytes = TUNING.limits.read.storedBytes }: Serving, request: Request, name: string): Promise<Response> {
	const { method } = request;
	if (!name) return method === 'GET' ? listOf(store, request) : refusal(405, 'method');
	// Only names of the grammar get to the store, so none can lead out of it.
	const file = parseName(name);
	if (!file) return refusal(400, 'name');
	if (method === 'GET') {
		const bytes = await store.get(name);
		if (bytes === 'unavailable') return refusal(404, 'unavailable');
		return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
	}
	if (method !== 'PUT' && method !== 'DELETE') return refusal(405, 'method');
	if (!own(file.device)) return refusal(403, 'not-yours');
	if (method === 'DELETE') await store.remove(name);
	else {
		const bytes = await bodyOf(request, maxBytes);
		if (!bytes) return refusal(413, 'too-big');
		// The device forgets a file once it is taken, and it never comes again: half of one would stay half.
		if (!(await check(file, bytes))) return refusal(400, 'damaged');
		await store.put(name, bytes);
		came?.();
	}
	return say(200, {});
}
