import { getConfig } from '#lib/server/config.ts';
import { clientConfig } from '#lib/server/config-schema.ts';
import { WIDE_COOKIE } from '#lib/wide.ts';
import { STILL_COOKIE } from '#lib/ui/still.svelte.ts';
import { DUST_COOKIE, readDustClock } from '#lib/ui/dust.ts';
import type { LayoutServerLoad } from './$types';

/** What every page needs to know about the server it runs on, and what this browser said last, so a page is drawn as the
 * browser will keep it: whether the screen was wide (#lib/wide.ts), whether the dust is still, and how far along its drift
 * it was (#lib/ui/still.svelte.ts, #lib/ui/dust.ts). */
export const load: LayoutServerLoad = ({ cookies }) => ({
	client: clientConfig(getConfig()),
	wide: cookies.get(WIDE_COOKIE) === '1',
	still: cookies.get(STILL_COOKIE) === '1',
	dust: readDustClock(cookies.get(DUST_COOKIE))
});
