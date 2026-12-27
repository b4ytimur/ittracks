// The same quick-log link for programs (Shortcuts' "Get contents of URL", Tasker, curl, an
// ESP32 button): answers JSON, or plain text with ?reply=text so Siri can read it out. A
// browser opening the link gets the page instead. Takes the key as ?key=… or a Bearer header.
import { json, text } from '@sveltejs/kit';
import { ActionError, appActor, type Actor } from '#lib/server/core/actor.ts';
import { findHabit } from '#lib/server/core/day.ts';
import { actorForKey, keyFrom } from '#lib/server/core/tokens.ts';
import { fail, requestId, unauthorized, unshownOn } from '#lib/server/core/http.ts';
import { cameFromElsewhere } from '#lib/server/guard.ts';
import { once, quickBody, quickLog, quickOnce, quickParams } from '#lib/server/core/quick.ts';
import type { RequestHandler } from './$types';
import { maybeLocked, planOf, scrub, withhold } from '#lib/server/withhold.ts';

/** A sentence for a signed-in browser, its private names scrambled while they are locked. */
const scrubbed = (locals: App.Locals, text: string) => {
	const plan = planOf(locals);
	return plan ? scrub(plan, text) : text;
};

const found = (actor: Actor, ref: string) => {
	try {
		return findHabit(actor, ref).id;
	} catch {
		return undefined;
	}
};

async function handle(event: Parameters<RequestHandler>[0], method: 'GET' | 'POST') {
	const { request, url, params, locals, cookies } = event;
	const key = keyFrom(request, url);
	const actor = key ? actorForKey(key, 'link') : locals.account ? { ...appActor(locals.account.id, cookies.get('tz')), ...unshownOn(locals) } : null;
	if (!actor) return unauthorized(!!key);
	// A page of another site can have a signed-in browser ask for this address without anyone opening it. The page of this
	// link asks the person first (+page.server.ts); here there is nobody to ask.
	if (!key && method === 'GET' && cameFromElsewhere(request.headers.get('sec-fetch-site'))) return fail(new ActionError('forbidden', 'Another site asked for this link, so nothing was logged.'));
	// A signed-in browser's own link, while private habits are hidden: the same as the page, which asks for the passcode.
	if (!key && maybeLocked(locals, found(actor, params.habit))) return fail(new ActionError('forbidden', 'Private habits are hidden, and this may be one of them, so nothing was logged. Show them first.'));
	let body: Record<string, string> = {};
	if (method === 'POST') {
		const type = request.headers.get('content-type') ?? '';
		try {
			if (type.includes('application/json')) {
				const sent: unknown = await request.json();
				if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return fail(new ActionError('invalid', 'The body is not a JSON object, so nothing was logged.'));
				body = Object.fromEntries(Object.entries(sent).map(([k, v]) => [k, v === null ? '' : String(v)]));
			}
			else if (type.includes('form')) body = Object.fromEntries([...(await request.formData()).entries()].map(([k, v]) => [k, String(v)]));
		} catch {
			return fail(new ActionError('invalid', 'The body could not be read, so nothing was logged.'));
		}
	}
	try {
		quickBody(body);
		const p = quickParams((k) => body[k] ?? url.searchParams.get(k));
		p.id ??= requestId(request);
		const run = () => quickOnce(actor, params.habit, p, () => quickLog(actor, params.habit, p));
		const out = method === 'GET' ? once(`${actor.tokenId ?? actor.accountId}|${url.pathname}|${url.search}|${p.id ?? ''}`, run) : run();
		if ((body.reply ?? url.searchParams.get('reply')) === 'text') return text(key ? out.message : scrubbed(locals, out.message), { headers: { 'cache-control': 'no-store' } });
		const answer = { ok: true, message: out.message, needsInput: out.needsInput, repeated: 'repeated' in out ? out.repeated : false, result: out.result };
		return json(key ? answer : withhold(planOf(locals), answer), { headers: { 'cache-control': 'no-store' } });
	} catch (e) {
		if ((body.reply ?? url.searchParams.get('reply')) === 'text' && e instanceof Error) return text(e.message, { status: 400 });
		return fail(e);
	}
}

export const GET: RequestHandler = (event) => handle(event, 'GET');
export const POST: RequestHandler = (event) => handle(event, 'POST');
