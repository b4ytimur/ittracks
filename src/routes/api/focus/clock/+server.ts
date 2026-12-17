// The focus timer's one clock for the account (server/focus-clock.ts): GET reads it, PUT keeps a device's change unless
// the one kept is newer (409, with the one kept). A locked private habit's aim comes without its names, marked locked.
import { error, json } from '@sveltejs/kit';
import { readHeld } from '#lib/focus/clock.ts';
import { lockedAim, readFocusClock, saveFocusClock } from '#lib/server/focus-clock.ts';
import { planOf, withhold } from '#lib/server/withhold.ts';
import type { RequestEvent, RequestHandler } from './$types';

function who({ locals }: Pick<RequestEvent, 'locals'>) {
	if (!locals.account || locals.actor?.source === 'link') error(401);
	return { id: locals.account.id, all: locals.privacy?.all ?? new Set<string>(), locked: locals.privacy?.locked ?? new Set<string>() };
}

/** The answer, held back as every page's is, with the clock's own locked aim kept (lockedAim). */
function answer(locals: App.Locals, data: { ok?: boolean; held: ReturnType<typeof readFocusClock> }, status = 200) {
	const locked = locals.privacy?.locked ?? new Set<string>();
	const held = lockedAim(data.held, locked);
	const plan = planOf(locals);
	const habit = held?.clock?.aim?.habitId;
	return json(withhold(plan && { ...plan, keep: new Set(habit ? [habit] : []) }, { ...data, held }), { status });
}

export const GET: RequestHandler = (e) => {
	const me = who(e);
	return answer(e.locals, { held: readFocusClock(me.id, me.all) });
};

export const PUT: RequestHandler = async (e) => {
	const me = who(e);
	const text = await e.request.text();
	if (text.length > 64_000) error(413, 'Too large for a clock');
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		error(400, 'Not a clock');
	}
	const change = readHeld(body);
	if (!change) error(400, 'Not a clock');
	const r = saveFocusClock(me.id, change, me.all);
	return answer(e.locals, r, r.ok ? 200 : 409);
};
