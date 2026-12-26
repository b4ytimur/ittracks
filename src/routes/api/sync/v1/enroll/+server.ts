// Signing a computer in, to sync through this server, and out again. Nobody is there to ask unless the config makes this one for that.
import { boot } from '#lib/server/boot.ts';
import { getConfig } from '#lib/server/config.ts';
import { refusal } from '#lib/sync/serve.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => (await boot(getConfig())).hub?.enroll(request) ?? refusal(404, 'no-sync');
export const DELETE: RequestHandler = async ({ request }) => (await boot(getConfig())).hub?.leave(request) ?? refusal(404, 'no-sync');
