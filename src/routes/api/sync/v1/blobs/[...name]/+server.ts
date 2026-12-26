// The files of the group that syncs through this server, by name; their list without one. As enroll, there only where the config says so.
import { boot } from '#lib/server/boot.ts';
import { getConfig } from '#lib/server/config.ts';
import { refusal } from '#lib/sync/serve.ts';
import type { RequestHandler } from './$types';

const answer: RequestHandler = async ({ request, params }) => (await boot(getConfig())).hub?.files(request, params.name) ?? refusal(404, 'no-sync');
export { answer as DELETE, answer as GET, answer as PUT };
