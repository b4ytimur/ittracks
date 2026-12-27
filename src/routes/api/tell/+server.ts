// "Say anything": a sentence goes in, and what was saved, what waits for a Yes and the answer come back. The same address
// takes the Yes, the No and the Undo. Only for who is signed in, and off (409) until there is a key in Settings.
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { ActionError } from '#lib/server/core/actor.ts';
import { pageActor } from '#lib/server/core/http.ts';
import { brainOf } from '#lib/server/tell/key.ts';
import { decide, tell, undo } from '#lib/server/tell/talk.ts';
import { SAY_MAX } from '#lib/tell/tell.ts';
import type { RequestHandler } from './$types';

const id = z.string().uuid();
const body = z.discriminatedUnion('op', [
	z.object({ op: z.literal('say'), id: z.string().min(1).max(60), talk: id.nullish(), say: z.string().trim().min(1, 'Say something first.').max(SAY_MAX, `That is more than ${SAY_MAX} characters. Say it in smaller parts.`) }),
	z.object({ op: z.literal('card'), talk: id, card: id, yes: z.boolean() }),
	z.object({ op: z.literal('undo'), talk: id, what: id })
]);

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	if (!locals.account) error(401);
	const parsed = body.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, parsed.error.issues[0].message);
	const b = parsed.data;
	const actor = pageActor(locals, cookies.get('tz'));
	try {
		if (b.op === 'card') return json({ card: decide(actor, b) });
		if (b.op === 'undo') return json(undo(actor, b));
		const brain = await brainOf(actor.accountId);
		if (!brain) error(409, 'Say anything is off: there is no key in Settings.');
		return json(await tell(actor, brain, b));
	} catch (e) {
		if (e instanceof ActionError) error(e.status, e.message);
		throw e;
	}
};
