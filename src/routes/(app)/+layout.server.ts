import { redirect } from '@sveltejs/kit';
import { accountCount } from '#lib/server/auth.ts';
import { getGroupings, getKinds, getSettings, tagGroups } from '#lib/server/settings.ts';
import { BAND_COOKIE, readFace } from '#lib/echo.ts';
import type { LayoutServerLoad } from './$types';
import { lockable } from '#lib/server/withhold.ts';
import { hasPasscode, passwordCanReset } from '#lib/server/private-lock.ts';
import { FOCUS_COOKIE, partName, readFocusCookie } from '#lib/focus/clock.ts';
import { scrambleOf } from '#lib/private/scramble.ts';

/**
 * What every page says of private habits (the hint line under its title, TitleLine): whether the account has a passcode,
 * whether they are shown on this sign-in, how many are hidden now, and while shown which habits they are.
 */
function privacyFor(locals: App.Locals) {
	const p = locals.privacy;
	const id = locals.account!.id;
	const link = locals.actor?.source === 'link';
	return {
		passcode: !link && hasPasscode(id),
		shown: !!p?.shown,
		hidden: link ? 0 : (p?.locked.size ?? 0),
		ids: p?.shown ? [...p.all] : [],
		canPassword: !link && passwordCanReset(id)
	};
}

/**
 * The focus timer as the cookie keeps it, so the tab on the bar is drawn as it is from the first paint (FocusTab): its
 * clock without the habit, the habit's name (a private one's scramble) and the time it was read at.
 */
function focusFace(raw: string | undefined, account: string) {
	const c = readFocusCookie(raw, account);
	if (!c) return null;
	const part = c.aim?.private ? null : partName(c);
	const name = c.aim ? `${c.aim.private || !c.aim.name ? scrambleOf(c.aim.habitId) : c.aim.name}${part ? ` · ${part}` : ''}` : null;
	return { clock: { ...c, aim: null }, name, now: Date.now() };
}

export const load: LayoutServerLoad = lockable(({ locals, cookies }) => {
	if (!locals.account) redirect(303, accountCount() === 0 ? '/setup' : '/login');
	// A quick-log link opened with a key shows its answer without the app around it.
	const id = locals.account.id;
	// Hints and examples on every page: which hints are done with (src/lib/hints.ts), this visit's turn, and whether its
	// hints are quiet (a reload after a Got it). The band a reload brings back, so it is drawn from the first paint.
	return {
		account: locals.account,
		linkOnly: locals.actor?.source === 'link',
		units: getKinds(id),
		groupings: getGroupings(id),
		tagGroups: tagGroups(id),
		hints: getSettings(id).hints ?? [],
		turn: locals.turn ?? 0,
		quiet: locals.quiet ?? false,
		band: readFace(cookies.get(BAND_COOKIE), id, Date.now()),
		privacy: privacyFor(locals),
		focus: locals.actor?.source === 'link' ? null : focusFace(cookies.get(FOCUS_COOKIE), id)
	};
});
