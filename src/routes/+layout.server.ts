import { getConfig } from '#lib/server/config.ts';
import { clientConfig } from '#lib/server/config-schema.ts';
import { WIDE_COOKIE } from '#lib/wide.ts';
import type { LayoutServerLoad } from './$types';

/** What every page needs to know about the server it runs on, and whether this browser's screen was wide last time
 * (#lib/wide.ts), so a page is drawn with its side column from the start. */
export const load: LayoutServerLoad = ({ cookies }) => ({ client: clientConfig(getConfig()), wide: cookies.get(WIDE_COOKIE) === '1' });
