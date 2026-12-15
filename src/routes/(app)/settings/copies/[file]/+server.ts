// Download one copy from Settings › Backups. For the person signed in only: a key never reaches
// this, and the file is found by its name in the listing, never by a path from the request.
import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { error } from '@sveltejs/kit';
import { accountCount } from '#lib/server/auth.ts';
import { copyPath } from '#lib/server/backups.ts';
import type { RequestHandler } from './$types';
import { gateDownload } from '#lib/server/withhold.ts';

export const GET: RequestHandler = ({ params, locals }) => {
	// It holds private habits too: while they are locked, it waits until they are shown.
	gateDownload(locals);
	// A quick-log link's key signs in for its own page only.
	if (!locals.account || locals.actor) error(401);
	// A copy is the whole database: with more than one account it would hand over the others'.
	if (accountCount() !== 1) error(403, 'A copy holds every account on this server, so it can only be downloaded on the server itself.');
	const path = copyPath(params.file);
	if (!path) error(404, 'That copy is not there any more.');
	return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
		headers: {
			'content-type': 'application/vnd.sqlite3',
			'content-length': String(statSync(path).size),
			'content-disposition': `attachment; filename="${params.file}"`,
			'cache-control': 'no-store'
		}
	});
};
