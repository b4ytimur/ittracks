// The HTTP side of the core: who is calling (a key or the signed-in app), and answers in one
// shape: { ok: true, result } or { ok: false, error: { code, message } }.
import { json, type RequestEvent } from '@sveltejs/kit';
import { ActionError, appActor, type Actor, type Source } from './actor';
import { actorForKey } from './tokens';
import { onceAsked } from '../ops';

/** The key from `Authorization: Bearer itk_…` only: API calls never take a key in the address. */
export function bearer(request: Request): string | null {
	return request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
}

/** The MCP server says so, so the event log can tell its logs apart. */
const sourceOf = (request: Request): Source => (request.headers.get('x-ittracks-client') === 'mcp' ? 'mcp' : 'key');

/** A key's actor, or the signed-in person's; null when neither. A wrong key is never the cookie's fallback. */
export function apiActor(event: Pick<RequestEvent, 'request' | 'locals' | 'cookies'>): Actor | null {
	const key = bearer(event.request);
	if (key) return actorForKey(key, sourceOf(event.request));
	return event.locals.account ? pageActor(event.locals, event.cookies.get('tz')) : null;
}

/** The signed-in person as a page reads for them: private habits, while locked, are kept from it as from a key without private access. */
export function pageActor(locals: App.Locals, tz?: string): Actor {
	const locked = locals.privacy?.locked;
	return { ...appActor(locals.account!.id, tz), ...(locked?.size ? { hidden: locked } : {}) };
}

/** The habits a signed-in screen hides, for an actor: see Actor.unshown. */
export const unshownOn = (locals: App.Locals): Pick<Actor, 'unshown'> => (locals.privacy?.locked.size ? { unshown: locals.privacy.locked } : {});

/** The signed-in person as one of a page's actions: what waited on a device counts from when it was tapped. */
export const tapActor = (locals: App.Locals, tz?: string): Actor => ({ ...appActor(locals.account!.id, tz), madeAt: locals.madeAt, ...unshownOn(locals) });

/**
 * The same, marking a routine: habits in it that are hidden with no sign of them (Privacy.quiet) stay as they are, as
 * nobody could see that they were logged.
 */
export const routineActor = (locals: App.Locals, tz?: string): Actor => ({ ...tapActor(locals, tz), ...(locals.privacy?.quiet ? { hidden: locals.privacy.locked, quiet: true } : {}) });

const NO_STORE = { 'cache-control': 'no-store' };

export function fail(e: unknown) {
	if (e instanceof ActionError)
		return json({ ok: false, error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } }, { status: e.status, headers: NO_STORE });
	console.error('action failed', e);
	return json({ ok: false, error: { code: 'server', message: 'Something went wrong on the server.' } }, { status: 500, headers: NO_STORE });
}

const ok = (result: unknown, more: object = {}) => json({ ok: true, result, ...more }, { headers: NO_STORE });

export function answer(run: () => unknown) {
	try {
		return ok(run());
	} catch (e) {
		return fail(e);
	}
}

/** The id a program gives a request it may send again (the header many clients and tools set by themselves). */
export function requestId(request: Request): string | null {
	const id = request.headers.get('idempotency-key')?.trim();
	if (id && id.length > 200) throw new ActionError('invalid', 'An Idempotency-Key has at most 200 characters.');
	return id || null;
}

/** The answer to a request that changes something: one sent again under its id says `repeated`, with what it was answered then. */
export function answerOnce(actor: Actor, request: Request, what: unknown, run: () => unknown) {
	try {
		const { result, repeated } = onceAsked(actor, requestId(request), what, run);
		return ok(result, repeated ? { repeated } : {});
	} catch (e) {
		return fail(e);
	}
}

/** No key, or a key that isn't (or is no longer) valid. */
export const unauthorized = (sentKey = false) =>
	json(
		{
			ok: false,
			error: {
				code: 'unauthorized',
				message: sentKey
					? 'That key is not valid: it may have been revoked or mistyped. Make a new one in Settings → Other apps → Keys.'
					: 'Send a key as "Authorization: Bearer itk_…". Make one in Settings → Other apps → Keys.'
			}
		},
		{ status: 401, headers: { ...NO_STORE, 'www-authenticate': 'Bearer' } }
	);
