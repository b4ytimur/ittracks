// Files kept by a server, as a device asks for them. serve.ts is the half that answers.
import type { BlobStore } from './types';

/** Where a server answers for its files, whatever its address. */
export const SYNC_PATH = '/api/sync/v1';
export const FILES_PATH = `${SYNC_PATH}/blobs`;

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

export interface HttpStoreParts {
	/** The server's address. */
	url: string;
	/** This device's key on it. */
	key: string;
	fetch?: typeof globalThis.fetch;
	/** How long one answer may take, in ms. */
	patience?: number;
}

export function httpStore({ url, key, fetch = globalThis.fetch, patience = 60_000 }: HttpStoreParts): BlobStore {
	const files = serverAddress(url) + FILES_PATH;
	/** `null` when the server has no such file. */
	async function ask(method: string, path: string, body?: Uint8Array): Promise<Response | null> {
		const answer = await fetch(files + path, {
			method,
			body: body as Uint8Array<ArrayBuffer> | undefined,
			headers: { authorization: `Bearer ${key}` },
			// Sent on to another address, the key and the data would go there too.
			redirect: 'error',
			signal: AbortSignal.timeout(patience)
		});
		if (answer.ok) return answer;
		if (answer.status === 404 && method === 'GET') return null;
		const said = (await answer.json().catch(() => null)) as { code?: unknown } | null;
		throw new Refused(typeof said?.code === 'string' ? said.code : `status ${answer.status}`, answer.status);
	}
	return {
		async list(prefix) {
			const answer = await ask('GET', `?prefix=${encodeURIComponent(prefix)}`);
			if (!answer) throw new Refused('no-sync', 404);
			return ((await answer.json()) as { names: string[] }).names;
		},
		async get(name) {
			const answer = await ask('GET', `/${name}`);
			return answer ? new Uint8Array(await answer.arrayBuffer()) : 'unavailable';
		},
		put: async (name, bytes) => void (await ask('PUT', `/${name}`, bytes)),
		remove: async (name) => void (await ask('DELETE', `/${name}`))
	};
}
