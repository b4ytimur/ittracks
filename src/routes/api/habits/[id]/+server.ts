// Change one line of a habit.
import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { habit } from '#lib/server/db/schema.ts';
import { habitPatch, patchHabit } from '#lib/server/habit-patch.ts';
import { ownedHabit } from '#lib/server/owned.ts';
import { pinnable, setIconTap, setPinned } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import type { RequestHandler } from './$types';
import { gateApi, lockedJson } from '#lib/server/withhold.ts';

export const PATCH: RequestHandler = async ({ request, locals, params, cookies }) => {
	if (!locals.account) error(401);
	gateApi(locals, params.id);
	const p = habitPatch.safeParse(await request.json().catch(() => null));
	if (!p.success) error(400, 'Not a change to a habit');
	if (p.data.pinned !== undefined) {
		if (!ownedHabit(locals.account.id, params.id)) error(404);
		// The same rule as Settings: a group has nothing of its own to log, so it gets no shortcut.
		if (p.data.pinned && !pinnable(locals.account.id, params.id)) return lockedJson(locals, { error: 'A group can’t go in the app icon’s menu: it has nothing of its own to log.' }, { status: 400 });
		// The menu holds four: the one that left is named, and `was` is the list before, for an Undo (/settings?/pins, restore).
		const { was, dropped } = setPinned(locals.account.id, params.id, p.data.pinned);
		const name = dropped ? (db.select({ name: habit.name }).from(habit).where(eq(habit.id, dropped)).get()?.name ?? null) : null;
		return lockedJson(locals, { ok: true, was, dropped: dropped && name ? { id: dropped, name } : null });
	}
	if (p.data.iconTap) {
		if (ownedHabit(locals.account.id, params.id)?.direction !== 'break') return lockedJson(locals, { error: 'Only a habit to break has slips and cravings to log.' }, { status: 400 });
		setIconTap(locals.account.id, params.id, p.data.iconTap);
		return lockedJson(locals, { ok: true });
	}
	const r = patchHabit(locals.account.id, params.id, p.data, userToday(locals.account.id, cookies.get('tz')));
	if ('error' in r) return lockedJson(locals, { error: r.error }, { status: r.status });
	if ('moved' in r) return lockedJson(locals, { error: 'This changed on another device.', moved: r.moved, form: r.form }, { status: 409 });
	return lockedJson(locals, r);
};
