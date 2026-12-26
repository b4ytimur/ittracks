// Full export for backups and analysis: ?format=json (default, restorable) or ?format=csv
// (tidy tables in a zip). Needs the "export" access; notes only with "notes" too.
import { apiActor, bearer, fail, unauthorized } from '#lib/server/core/http.ts';
import { exportCsvZip, exportJson } from '#lib/server/core/export.ts';
import type { RequestHandler } from './$types';
import { gateDownload } from '#lib/server/withhold.ts';
import { ActionError } from '#lib/server/core/actor.ts';

export const GET: RequestHandler = (event) => {
	const actor = apiActor(event);
	if (!actor) return unauthorized(!!bearer(event.request));
	// Downloaded from Settings with private habits locked: it waits until they are shown.
	if (!bearer(event.request)) gateDownload(event.locals);
	try {
		const format = event.url.searchParams.get('format') ?? 'json';
		if (format !== 'csv' && format !== 'json') throw new ActionError('invalid', `Unknown format “${format}”. Use json (a full backup) or csv (tables in a zip).`);
		if (format === 'csv') {
			const { body, today } = exportCsvZip(actor);
			return new Response(body as unknown as BodyInit, {
				headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="ittracks-export-${today}.zip"`, 'cache-control': 'no-store' }
			});
		}
		const file = exportJson(actor);
		return new Response(JSON.stringify(file), {
			headers: {
				'content-type': 'application/json',
				'content-disposition': `attachment; filename="ittracks-export-${file.exportedAt.slice(0, 10)}.json"`,
				'cache-control': 'no-store'
			}
		});
	} catch (e) {
		return fail(e);
	}
};
