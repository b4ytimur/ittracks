// Private habits' passcode: shown and hidden again, made, changed, and set anew with the recovery phrase or the sign-in
// password (src/lib/server/private-lock.ts). The page itself is where a link to a locked habit's page lands: it asks for
// the passcode and goes on to the page. Each action answers a form without script too, going back where it was sent from.
import { fail, redirect, type Cookies, type RequestEvent } from '@sveltejs/kit';
import { ownPath } from '#lib/own-path.ts';
import { SESSION_COOKIE } from '#lib/server/auth.ts';
import {
	SHOWN_COOKIE,
	changePasscode,
	hasPasscode,
	hidePrivate,
	makePasscode,
	passcodeProblem,
	passwordCanReset,
	resetPasscode,
	showPrivate,
	type Tried
} from '#lib/server/private-lock.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { waitWords } from '#lib/server/throttle.ts';
import { lockable, lockActions } from '#lib/server/withhold.ts';
import type { Actions, PageServerLoad } from './$types';

/** Where to go once shown: a page of this app, never another site; Today when nothing says. */
const back = (to: FormDataEntryValue | string | null): string => ownPath(to) ?? '/';

/** The shown token, for as long as the browser is open: no expiry, so it goes when the browser closes. */
function keep(cookies: Cookies, url: URL, token: string) {
	cookies.set(SHOWN_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' });
}

/** A refused try, said in place. */
function refused(tried: Tried & { ok: false }, what = "That isn't it.") {
	if (tried.wait) return fail(429, { problem: `Too many tries. Try again ${waitWords(tried.wait * 1000)}.`, wait: tried.wait });
	return fail(400, { problem: what });
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '');

/** A form sent from a page with script answers with data; one without goes back to the page it came from. */
const scripted = (e: RequestEvent) => e.request.headers.get('x-sveltekit-action') === 'true';

export const load: PageServerLoad = lockable(({ locals, url }) => {
	const p = locals.privacy;
	const to = back(url.searchParams.get('to'));
	// Nothing to ask: shown already, or nothing is private behind a passcode.
	if (!p?.passcode || p.shown) redirect(303, to);
	return { to, canPassword: passwordCanReset(locals.account!.id) };
});

export const actions: Actions = lockActions({
	/** Show every private habit on this sign-in. */
	show: async (e) => {
		const { request, locals, cookies, url } = e;
		const form = await request.formData();
		const tried = await showPrivate(locals.account!.id, cookies.get(SESSION_COOKIE), text(form, 'passcode'));
		if (!tried.ok) return refused(tried);
		keep(cookies, url, tried.token);
		if (!scripted(e)) redirect(303, back(form.get('to')));
		return { shown: true };
	},
	/** Hide them again. */
	hide: async (e) => {
		const { request, cookies } = e;
		const form = await request.formData();
		hidePrivate(cookies.get(SHOWN_COOKIE));
		cookies.delete(SHOWN_COOKIE, { path: '/' });
		if (!scripted(e)) redirect(303, back(form.get('to')));
		return { hidden: true };
	},
	/** Leave no sign of them on Today while they are hidden, or a row for each again: said only while they show, as the rows would tell. */
	quiet: async ({ request, locals }) => {
		const on = (await request.formData()).get('on') === '1';
		if (!on && locals.privacy?.locked.size) return fail(403, { problem: 'Show your private habits first.' });
		saveSettings(locals.account!.id, { privateQuiet: on });
		return { quiet: on };
	},
	/** Make the account's passcode, the first time a habit is kept private: shown at once, with the recovery phrase to keep. */
	make: async ({ request, locals, cookies, url }) => {
		const form = await request.formData();
		const passcode = text(form, 'passcode');
		const problem = passcodeProblem(passcode, text(form, 'again'));
		if (problem) return fail(400, { problem });
		const id = locals.account!.id;
		if (hasPasscode(id)) return fail(400, { problem: 'There is a passcode already: change it in Settings, under Account.' });
		const phrase = await makePasscode(id, passcode);
		if (!phrase) return fail(400, { problem: 'There is a passcode already: change it in Settings, under Account.' });
		// Just made, so known: what is private shows now, as it did before there was a passcode, until it hides.
		const shown = await showPrivate(id, cookies.get(SESSION_COOKIE), passcode);
		if (shown.ok) keep(cookies, url, shown.token);
		return { phrase };
	},
	/** Change it, given the one there is. */
	change: async ({ request, locals }) => {
		const form = await request.formData();
		const next = text(form, 'next');
		const problem = passcodeProblem(next, text(form, 'again'));
		if (problem) return fail(400, { problem });
		const tried = await changePasscode(locals.account!.id, text(form, 'current'), next);
		if (!tried.ok) return refused(tried, 'Your passcode now isn’t that.');
		return { changed: true };
	},
	/** Set a new one with the recovery phrase or, on a server, the sign-in password. Every sign-in's shown habits hide. */
	reset: async ({ request, locals, cookies, url }) => {
		const form = await request.formData();
		const next = text(form, 'next');
		const problem = passcodeProblem(next, text(form, 'again'));
		if (problem) return fail(400, { problem });
		const id = locals.account!.id;
		const proof = form.has('password') ? { password: text(form, 'password') } : { phrase: text(form, 'phrase') };
		const tried = await resetPasscode(id, proof, next);
		if (!tried.ok) return refused(tried, 'password' in proof ? 'That isn’t your sign-in password.' : 'That isn’t the recovery phrase.');
		// Set anew here, so shown here.
		const shown = await showPrivate(id, cookies.get(SESSION_COOKIE), next);
		if (shown.ok) keep(cookies, url, shown.token);
		return { phrase: tried.phrase };
	}
});
