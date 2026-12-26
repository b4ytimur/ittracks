// This device as a place for reminders to go: a browser's push subscription, or the desktop app's
// switch for this computer. The notifier the config picks reads the body.
import { error, json } from '@sveltejs/kit';
import { SESSION_COOKIE, sessionIdOf } from '#lib/server/auth.ts';
import { notifier } from '#lib/server/notify.ts';
import type { RequestHandler } from './$types';

/** Send reminders here. */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	if (!locals.account) error(401);
	const token = cookies.get(SESSION_COOKIE);
	const why = notifier().add(locals.account.id, await request.json().catch(() => null), token ? sessionIdOf(token) : null);
	if (why) error(400, why);
	return json({ ok: true });
};

/** Stop sending them here. */
export const DELETE: RequestHandler = async ({ request, locals }) => {
	if (!locals.account) error(401);
	notifier().remove(locals.account.id, await request.json().catch(() => null));
	return json({ ok: true });
};
