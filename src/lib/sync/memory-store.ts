// Files kept in memory: for tests, and the reference for what a store does.
import type { BlobStore } from './types';

export function memoryStore(files = new Map<string, Uint8Array>()): BlobStore {
	return {
		list: async (prefix) => [...files.keys()].filter((n) => n.startsWith(prefix)),
		get: async (name) => files.get(name)?.slice() ?? 'unavailable',
		put: async (name, bytes) => void (files.has(name) || files.set(name, bytes.slice())),
		remove: async (name) => void files.delete(name)
	};
}
