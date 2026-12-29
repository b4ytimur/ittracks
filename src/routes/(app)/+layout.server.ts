import { redirect } from '@sveltejs/kit';
import { SESSION_COOKIE, sessionIdOf, signInPath } from '#lib/server/auth.ts';
import { notifier, unheardOf } from '#lib/server/notify.ts';
import { getGroupings, getKinds, getSettings, getViews, tagGroups } from '#lib/server/settings.ts';
import { BAND_COOKIE, readFace } from '#lib/echo.ts';
import type { LayoutServerLoad } from './$types';
import { userToday } from '#lib/server/today.ts';
import { hearState } from '#lib/server/hear/model.ts';
import { tellSetting } from '#lib/server/tell/key.ts';
import { addDays } from '#lib/engine/dates.ts';
import { logWindow } from '#lib/engine/backfill.ts';
import { isHidden } from '#lib/views.ts';
import type { CanAdd } from '#lib/ui/AddHere.svelte';
import { PRIVACY } from '#lib/private/shown.ts';
import { lockable } from '#lib/server/withhold.ts';
import { hasPasscode, passwordCanReset, privateSet } from '#lib/server/private-lock.ts';
import { busy, DEVICE_COOKIE, FOCUS_COOKIE, readFocusCookie, type Held, type Kind } from '#lib/focus/clock.ts';
import { lockedAim, readFocusClock } from '#lib/server/focus-clock.ts';
import type { Cookies } from '@sveltejs/kit';

/**
 * What every page says of private habits (the hint line under its title, TitleLine): whether the account has a passcode,
 * whether they are shown on this sign-in, how many are hidden now, whether pages are to give no sign of them then, and while shown which habits they are.
 */
function privacyFor(locals: App.Locals) {
	const p = locals.privacy;
	const id = locals.account!.id;
	const link = locals.actor?.source === 'link';
	return {
		passcode: !link && hasPasscode(id),
		shown: !!p?.shown,
		hidden: link ? 0 : (p?.locked.size ?? 0),
		quiet: !link && !!getSettings(id).privateQuiet,
		ids: p?.shown ? [...p.all] : [],
		set: p && privateSet(p),
		canPassword: !link && passwordCanReset(id)
	};
}

/**
 * The focus timer as it is now, so the title line's timer is drawn right from the first paint (FocusTab) and the browser
 * starts from it (focus.svelte.ts keepFocus): the newer of the clock this browser keeps in its cookie and the one kept
 * for every device (server/focus-clock.ts). `away`: the kind of device it runs on, when that isn't this one.
 */
function focusNow(locals: App.Locals, cookies: Cookies): { held: Held | null; away: Kind | null; now: number } {
	const id = locals.account!.id;
	const here = cookies.get(DEVICE_COOKIE) ?? '';
	const mine = readFocusCookie(cookies.get(FOCUS_COOKIE), id);
	const all = readFocusClock(id, locals.privacy?.all ?? new Set());
	const now = Date.now();
	const locked = locals.privacy?.locked ?? new Set<string>();
	const newer = all && (!mine || all.at > mine.at);
	// This browser's own, newer than any other device's change: the kind is this device's, which the browser knows.
	const held = newer ? all : mine && { clock: mine.clock, device: here, kind: 'computer' as const, at: mine.at };
	const habit = held?.clock?.aim?.habitId;
	if (habit) KEEP.set(locals, new Set([habit]));
	return { held: lockedAim(held, locked), away: newer && all.device !== here && busy(all.clock) ? all.kind : null, now };
}

/** The habit the timer is for, by request: its aim stays on the layout's answer while private habits are hidden, marked locked. */
const KEEP = new WeakMap<App.Locals, ReadonlySet<string>>();
const focusKeep = ({ locals }: { locals: App.Locals }): ReadonlySet<string> => KEEP.get(locals) ?? new Set();

/** What the + in a phone's bar can add, on every page (AddHere). */
function canAdd(accountId: string, tz: string | undefined): CanAdd {
	const settings = getSettings(accountId);
	const views = getViews(accountId);
	const today = userToday(accountId, tz);
	const tell = !!tellSetting(accountId);
	return {
		today,
		dayStart: settings.dayStart ?? '00:00',
		todos: !isHidden(views, 'todos'),
		reminds: notifier().targets(accountId) > 0,
		past: logWindow(addDays(today, -1), today, settings.pastDays) === 'ok',
		note: !isHidden(views, 'journal'),
		tell,
		talk: tell && hearState().state === 'on'
	};
}

export const load: LayoutServerLoad = lockable(({ locals, cookies, depends }: Parameters<LayoutServerLoad>[0]) => {
	// A habit made private, or not any more, on its own page: every page's frame follows, and the page itself stays.
	depends(PRIVACY);
	if (!locals.account) redirect(303, signInPath());
	// A quick-log link opened with a key shows its answer without the app around it, and nothing else of the account's.
	const link = locals.actor?.source === 'link';
	const id = locals.account.id;
	const privacy = privacyFor(locals);
	const token = cookies.get(SESSION_COOKIE);
	// Hints and examples on every page: which hints are done with (src/lib/hints.ts), this visit's turn, and whether its
	// hints are quiet (a reload after a Got it). The band a reload brings back, so it is drawn from the first paint.
	return {
		account: link ? { id, username: '' } : locals.account,
		linkOnly: link,
		canAdd: link ? null : canAdd(id, cookies.get('tz')),
		/** When this was read: a page from this device's copy, or one left open, is older than it looks (#lib/fresh.ts). */
		readAt: Date.now(),
		units: link ? [] : getKinds(id),
		groupings: link ? [] : getGroupings(id),
		tagGroups: link ? {} : tagGroups(id),
		hints: getSettings(id).hints ?? [],
		turn: locals.turn ?? 0,
		quiet: locals.quiet ?? false,
		band: readFace(cookies.get(BAND_COOKIE), id, Date.now(), privacy.set),
		privacy,
		/** Set while the server knows of no reminders on this device's sign-in: the device says so if it has them on. */
		remindKey: token && !link ? unheardOf(sessionIdOf(token)) : null,
		focus: link ? null : focusNow(locals, cookies),
		focusGoal: getSettings(id).focusGoal ?? null
	};
}, { keep: focusKeep });
