// Files kept by a server, as a computer asks for them, and signing in there. serve.ts is the half that answers.
import type { BlobStore } from './types';

/** Where a server answers for its files, whatever its address. */
export const SYNC_PATH = '/api/sync/v1';
export const FILES_PATH = `${SYNC_PATH}/blobs`;
export const SIGN_IN_PATH = `${SYNC_PATH}/enroll`;

/** The server said no, and why, in a word that means the same to every version of either side. */
export class Refused extends Error {
	constructor(
		readonly why: string,
		readonly status: number
	) {
		super(`The server refused: ${why}`);
	}
}

const HERE = ['localhost', '127.0.0.1', '[::1]'];
/** A server's address. Throws for one that would have the data and the key cross the network for anyone to read. */
export function serverAddress(url: string): string {
	const { protocol, hostname, origin } = new URL(url);
	if (protocol !== 'https:' && !(protocol === 'http:' && HERE.includes(hostname))) throw new Error('The address of a server has to start with https://');
	return origin;
}

export interface Server {
	/** Its address. */
	url: string;
	fetch?: typeof globalThis.fetch;
	/** How long one answer may take, in ms. */
	patience?: number;
}

/** Asks a server something. Null when it has nothing by that name. */
async function askOf({ url, fetch = globalThis.fetch, patience = 60_000 }: Server, path: string, init: RequestInit): Promise<Response | null> {
	// Sent on to another address, what is asked would go there too: the data, and the key or the password.
	const answer = await fetch(serverAddress(url) + path, { ...init, redirect: 'error', signal: AbortSignal.timeout(patience) });
	if (answer.ok || answer.status === 304) return answer;
	if (answer.status === 404 && init.method === 'GET') return null;
	const said = (await answer.json().catch(() => null)) as { code?: unknown } | null;
	throw new Refused(typeof said?.code === 'string' ? said.code : `status ${answer.status}`, answer.status);
}

export interface SignIn {
	username: string;
	password: string;
	/** What this computer calls itself there. */
	name: string;
	/** The id it writes under, when it comes back to its group: an earlier key of its own may still hold that there. */
	device?: string;
}
/** Signs this computer in. The password goes there once and is kept nowhere; the key is what it is known by from then on. */
export async function signIn(server: Server, who: SignIn): Promise<{ key: string; group: string }> {
	const answer = await askOf(server, SIGN_IN_PATH, { method: 'POST', body: JSON.stringify(who), headers: { 'content-type': 'application/json' } });
	return answer!.json();
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });
/** Has the server take a key of this computer's away. Fine too when it did that already. */
export async function signOut(server: Server, key: string): Promise<void> {
	try {
		await askOf(server, SIGN_IN_PATH, { method: 'DELETE', headers: { ...bearer(key), 'content-type': 'application/json' } });
	} catch (e) {
		if (!(e instanceof Refused && e.why === 'revoked')) throw e;
	}
}

/** `key`: this computer's, on that server. */
export function httpStore({ key, ...server }: Server & { key: string }): BlobStore {
	serverAddress(server.url);
	// What says nothing of its kind is taken for a form by the server's framework, and refused.
	const headers = { ...bearer(key), 'content-type': 'application/octet-stream' };
	const ask = (method: string, path: string, body?: Uint8Array, more?: Record<string, string>) => askOf(server, FILES_PATH + path, { method, headers: { ...headers, ...more }, body: body as Uint8Array<ArrayBuffer> | undefined });
	/** The last list by each prefix, with the server's tag for it: while nothing is new, only the tag crosses the network. */
	const lists = new Map<string, { tag: string; names: string[] }>();
	return {
		async list(prefix) {
			const had = lists.get(prefix);
			const answer = await ask('GET', `?prefix=${encodeURIComponent(prefix)}`, undefined, had && { 'if-none-match': had.tag });
			if (!answer) throw new Refused('no-sync', 404);
			if (answer.status === 304 && had) return [...had.names];
			const { names } = (await answer.json()) as { names: string[] };
			const tag = answer.headers.get('etag');
			if (tag) lists.set(prefix, { tag, names });
			return [...names];
		},
		async get(name) {
			const answer = await ask('GET', `/${name}`);
			return answer ? new Uint8Array(await answer.arrayBuffer()) : 'unavailable';
		},
		put: async (name, bytes) => void (await ask('PUT', `/${name}`, bytes)),
		remove: async (name) => void (await ask('DELETE', `/${name}`))
	};
}
