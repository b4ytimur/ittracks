const text = new TextEncoder();

/** In hex. */
export async function sha256(b: Uint8Array | string): Promise<string> {
	const h = new Uint8Array(await crypto.subtle.digest('SHA-256', (typeof b === 'string' ? text.encode(b) : b) as Uint8Array<ArrayBuffer>));
	return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}
