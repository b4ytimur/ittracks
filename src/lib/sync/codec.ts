// The codec that seals nothing: gzip only. For tests, and for a server the user runs, over TLS. A folder
// gets one that encrypts, behind the same interface.
import type { Codec } from './types';

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream, maxBytes = Infinity): Promise<Uint8Array> {
	const out: Uint8Array[] = [];
	let size = 0;
	const reader = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(through as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
	for (let r = await reader.read(); !r.done; r = await reader.read()) {
		size += r.value.length;
		if (size > maxBytes) {
			await reader.cancel();
			throw new Error('Opens to more than a reader takes');
		}
		out.push(r.value);
	}
	const all = new Uint8Array(size);
	let at = 0;
	for (const part of out) {
		all.set(part, at);
		at += part.length;
	}
	return all;
}

export const plainCodec: Codec = {
	name: 'none',
	seal: (_header, inner) => pipe(inner, new CompressionStream('gzip')),
	open: (_header, body, maxBytes) => pipe(body, new DecompressionStream('gzip'), maxBytes)
};
