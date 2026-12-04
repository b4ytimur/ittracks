import { getConfig } from '#lib/server/config.ts';
import { clientConfig } from '#lib/server/config-schema.ts';
import type { LayoutServerLoad } from './$types';

/** What every page needs to know about the server it runs on. */
export const load: LayoutServerLoad = () => ({ client: clientConfig(getConfig()) });
