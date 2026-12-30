// Speech to words for the held + of a phone. GET: whether this server can do it, and how far its files are. POST: a piece
// of what somebody says goes in as sound (talk/hear.ts), and the words so far come back; `wake` says that somebody may
// talk soon. Only for who is signed in.
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { ActionError } from '#lib/server/core/actor.ts';
import { hear, wake } from '#lib/server/hear/hear.ts';
import { hearState } from '#lib/server/hear/model.ts';
import { SAMPLES_MAX } from '#lib/talk/hear.ts';
import type { RequestHandler } from './$types';

const asked = z.object({ id: z.string().min(1).max(60), n: z.coerce.number().int().min(0).max(5000), last: z.enum(['end', 'drop']).optional() });

export const GET: RequestHandler = ({ locals }) => {
	if (!locals.account) error(401);
	return json(hearState());
};

export const POST: RequestHandler = async ({ request, url, locals }) => {
	if (!locals.account) error(401);
	if (url.searchParams.has('wake')) {
		wake();
		return json({});
	}
	const parsed = asked.safeParse(Object.fromEntries(url.searchParams));
	const raw = new DataView(await request.arrayBuffer());
	if (!parsed.success || raw.byteLength % 2 || raw.byteLength / 2 > SAMPLES_MAX) error(400, 'That isn’t a piece of sound.');
	const sound = Float32Array.from({ length: raw.byteLength / 2 }, (_, i) => raw.getInt16(2 * i, true) / 32768);
	try {
		return json(await hear(locals.account.id, { ...parsed.data, sound }));
	} catch (e) {
		if (e instanceof ActionError) error(e.status, e.message);
		throw e;
	}
};
