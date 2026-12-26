import { getConfig } from '#lib/server/config.ts';
import { clientConfig } from '#lib/server/config-schema.ts';
import { readScreen, WIDE_COOKIE } from '#lib/wide.ts';
import { STILL_COOKIE } from '#lib/ui/still.svelte.ts';
import { DUST_COOKIE, readDustClock } from '#lib/ui/dust.ts';
import { getSettings } from '#lib/server/settings.ts';
import { lookOf } from '#lib/themes/custom.ts';
import type { LayoutServerLoad } from './$types';

/** What every page needs to know about the server it runs on, and what this browser said last, so a page is drawn as the
 * browser will keep it: whether the screen was wide or a phone's (#lib/wide.ts), whether the dust is still, and how far along its drift
 * it was (#lib/ui/still.svelte.ts, #lib/ui/dust.ts); and the account's theme, so the page is painted in it from its first
 * frame (#lib/themes). Signed out, it is Stone. */
export const load: LayoutServerLoad = ({ cookies, locals }) => ({
	client: clientConfig(getConfig()),
	...readScreen(cookies.get(WIDE_COOKIE)),
	still: cookies.get(STILL_COOKIE) === '1',
	dust: readDustClock(cookies.get(DUST_COOKIE)),
	look: lookOf(locals.account ? getSettings(locals.account.id) : {})
});
