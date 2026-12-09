// Settings › Other apps › AI assistants › Download the Claude extension: the MCP Bundle, made for
// this server (src/lib/server/mcp-bundle.ts). For the person signed in only; it holds no key.
import { error } from '@sveltejs/kit';
import { bundle } from '#lib/server/mcp-bundle.ts';
import { getConfig } from '#lib/server/config.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, url }) => {
	// A quick-log link's key signs in for its own page only.
	if (!locals.account || locals.actor) error(401);
	// The desktop app's port can change: the script finds the app on this computer, so the bundle names no address.
	const body = bundle({ origin: getConfig().mcpDiscovery ? null : url.origin });
	return new Response(body as unknown as BodyInit, {
		headers: {
			'content-type': 'application/zip',
			'content-length': String(body.byteLength),
			'content-disposition': 'attachment; filename="ittracks.mcpb"',
			'cache-control': 'no-store'
		}
	});
};
