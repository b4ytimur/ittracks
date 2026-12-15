// J6: the whole journal as Markdown, one file per day (2026-11-21.md) in a zip, in the
// style of Obsidian daily notes: unzip it into a vault folder. Only the owner can download it.
import { error } from '@sveltejs/kit';
import { getViews } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { loadJournal } from '#lib/server/journal.ts';
import { zip } from '#lib/zip.js';
import { dayMarkdown } from '#lib/journal.ts';
import { isHidden } from '#lib/views.ts';
import type { RequestHandler } from './$types';
import { gateDownload } from '#lib/server/withhold.ts';

export const GET: RequestHandler = ({ locals, cookies }) => {
	// It holds private habits too: while they are locked, it waits until they are shown.
	gateDownload(locals);
	const accountId = locals.account?.id;
	if (!accountId) error(401, 'Sign in first');
	if (isHidden(getViews(accountId), 'journal')) error(404, 'The Journal is switched off');
	const today = userToday(accountId, cookies.get('tz'));
	const days = loadJournal(accountId, { from: '0000-01-01', to: today }, { today });
	const files = days.map((d) => ({ name: `ittracks-journal/${d.date}.md`, text: dayMarkdown(d) }));
	const body = zip(files.length ? files : [{ name: 'ittracks-journal/README.md', text: '# Journal\n\nNothing written yet.\n' }]);
	return new Response(body as unknown as BodyInit, {
		headers: {
			'content-type': 'application/zip',
			'content-disposition': `attachment; filename="ittracks-journal-${today}.zip"`,
			'cache-control': 'no-store'
		}
	});
};
