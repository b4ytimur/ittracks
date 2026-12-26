// Pages and their data sent compressed: a page is mostly words and markup, and goes over the network at about a sixth of
// its size. The built files are compressed when the app is built (vite.config.ts); this is for what is made per request.
// Off on the desktop (config `compress`), where the server and the page are on one computer.
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

/** Smaller than this fits one packet as it is. */
export const WORTH = 1024;

const TEXT = /^(?:text\/|application\/(?:json|javascript|xml|manifest\+json|[\w.-]+\+(?:json|xml))|image\/svg\+xml)/;

const run = {
	br: promisify(brotliCompress),
	gzip: promisify(gzip)
};
/** Quick settings: the smallest result takes many times longer than sending the few bytes it saves. */
const pack = {
	br: (b: Uint8Array) => run.br(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 4, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT, [constants.BROTLI_PARAM_SIZE_HINT]: b.byteLength } }),
	gzip: (b: Uint8Array) => run.gzip(b, { level: 6 })
};
export type Encoding = keyof typeof pack;

/** The encoding to answer in: the first of ours the browser takes, or none. */
export function encodingFor(accept: string | null): Encoding | null {
	const takes = new Map(
		(accept ?? '').split(',').map((part) => {
			const [name, ...params] = part.trim().toLowerCase().split(/\s*;\s*/);
			const q = params.find((p) => p.startsWith('q='));
			return [name, q ? Number(q.slice(2)) : 1] as const;
		})
	);
	return (Object.keys(pack) as Encoding[]).find((e) => (takes.get(e) ?? 0) > 0) ?? null;
}

/**
 * The answer, compressed where that helps: text of a known length, over WORTH. A stream goes as it comes, and so does what
 * is compressed already.
 */
export async function compressed(request: Request, response: Response): Promise<Response> {
	const { headers } = response;
	const length = Number(headers.get('content-length'));
	if (!response.body || !(length >= WORTH) || response.status === 206 || headers.has('content-encoding') || !TEXT.test(headers.get('content-type') ?? '')) return response;
	headers.append('vary', 'Accept-Encoding');
	const encoding = request.method === 'HEAD' ? null : encodingFor(request.headers.get('accept-encoding'));
	if (!encoding) return response;
	const body = await pack[encoding](new Uint8Array(await response.arrayBuffer()));
	headers.set('content-encoding', encoding);
	headers.set('content-length', String(body.byteLength));
	// Another form of the same answer: a tag that promises the same bytes no longer holds.
	const tag = headers.get('etag');
	if (tag && !tag.startsWith('W/')) headers.set('etag', `W/${tag}`);
	return new Response(body as unknown as BodyInit, { status: response.status, statusText: response.statusText, headers });
}
