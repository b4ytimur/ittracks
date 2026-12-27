// Run one v1 action: POST a JSON body with its input. See GET /api/v1/actions for the list. One that changes something
// can carry an Idempotency-Key: sent again with the same one, it counts once and gets the first answer.
import { json } from '@sveltejs/kit';
import { changesData, runAction } from '#lib/server/core/actions.ts';
import { answer, answerOnce, apiActor, bearer, fail, unauthorized } from '#lib/server/core/http.ts';
import { ActionError } from '#lib/server/core/actor.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	const actor = apiActor(event);
	if (!actor) return unauthorized(!!bearer(event.request));
	// JSON only: a cross-site form can't send it without the browser asking first.
	if (!(event.request.headers.get('content-type') ?? '').includes('application/json'))
		return json({ ok: false, error: { code: 'invalid', message: 'Send the input as JSON (Content-Type: application/json).' } }, { status: 415 });
	let input: unknown;
	try {
		const text = await event.request.text();
		input = text.trim() ? JSON.parse(text) : {};
	} catch {
		return fail(new ActionError('invalid', 'The body is not valid JSON.'));
	}
	const { name } = event.params;
	const run = () => runAction(actor, name, input);
	return changesData(name) ? answerOnce(actor, event.request, [name, input], run) : answer(run);
};
