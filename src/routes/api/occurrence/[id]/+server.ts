// Actions from a reminder notification's buttons, sent by the service worker or the desktop app.
import { error, json } from '@sveltejs/kit';
import { ownedOccurrence } from '#lib/server/owned.ts';
import { timeIn } from '#lib/server/today.ts';
import { ActionError, appActor } from '#lib/server/core/actor.ts';
import { reminderAction } from '#lib/reminder.ts';
import { unshownOn } from '#lib/server/core/http.ts';
import { doneOcc } from '#lib/server/core/log.ts';
import { snooze } from '#lib/server/reminders.ts';
import { getSettings } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.account) error(401);
	const o = ownedOccurrence(locals.account.id, params.id);
	if (!o) error(404);
	const body = (await request.json().catch(() => null)) as { action?: string } | null;
	const { action, at } = reminderAction(body?.action);
	if (action === 'snooze') {
		snooze(o.habit.id, o.occ.date, timeIn(getSettings(locals.account.id).timeZone));
		return json({ ok: true });
	}
	// A tracker's Log: the service worker opens today's log to fill in.
	if (action === 'log') return json({ ok: false, open: `/log/${o.occ.id}?quick` }, { status: 409 });
	if (o.occ.status !== 'due') return json({ ok: true, already: o.occ.status });
	const actor = { ...appActor(locals.account.id, undefined, 'reminder'), ...unshownOn(locals) };
	let r: ReturnType<typeof doneOcc>;
	try {
		if (action === 'done') r = doneOcc(actor, o.occ, 'same', null, at);
		else if (action === 'minimum') r = doneOcc(actor, o.occ, 'targets', 'minimum', at);
		else error(400, 'Unknown action');
	} catch (e) {
		// Its time was changed since the reminder went out: Today shows the times it has.
		if (e instanceof ActionError) return json({ ok: false, open: '/' }, { status: 409 });
		throw e;
	}
	// A required field is still empty: the service worker opens the quick log instead.
	if (r === 'needsInput') return json({ ok: false, open: `/log/${o.occ.id}?quick${at === undefined ? '' : `&at=${at ?? 'any'}`}` }, { status: 409 });
	return json({ ok: true });
};
