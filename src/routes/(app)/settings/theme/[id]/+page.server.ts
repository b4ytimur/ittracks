// A theme of your own, in the editor: the account's themes and which is in use, read as Settings reads them. The page
// saves through /api/settings as the Theme line does.
import { getSettings } from '#lib/server/settings.ts';
import { lockable } from '#lib/server/withhold.ts';
import { STONE } from '#lib/themes/presets.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = lockable(({ locals, params }) => {
	const all = getSettings(locals.account!.id);
	return { id: params.id, theme: all.theme ?? STONE, scheme: all.scheme ?? 'device', themes: all.themes ?? [] };
});
