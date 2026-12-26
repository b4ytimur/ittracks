import { fail, redirect } from '@sveltejs/kit';
import { accountCount, startSession } from '#lib/server/auth.ts';
import { signIn } from '#lib/server/sign-in.ts';
import { waitWords } from '#lib/server/throttle.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (accountCount() === 0) redirect(303, '/setup');
	if (locals.account) redirect(303, '/');
};

/** Null where the proxy in front doesn't say it as configured (ADDRESS_HEADER): signing in still works then. */
function addressOf(ask: () => string): string | null {
	try {
		return ask();
	} catch {
		return null;
	}
}

export const actions: Actions = {
	default: async ({ request, cookies, url, getClientAddress }) => {
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const r = await signIn(username, String(form.get('password') ?? ''), addressOf(getClientAddress));
		if ('wait' in r) return fail(429, { error: `Too many tries. Try again ${waitWords(r.wait)}.`, field: 'password', username, forgot: true });
		if ('refused' in r && r.refused === 'no-password')
			return fail(400, {
				error: 'This data came from the ittracks app and has no password yet. On the server, run: docker compose exec ittracks node scripts/set-password.mjs',
				field: 'password',
				username,
				forgot: false
			});
		// A forgotten password is set again on the server; the page says how (src/routes/login/+page.svelte).
		if ('refused' in r) return fail(400, { error: 'Wrong username or password.', field: 'password', username, forgot: true });
		startSession(r.account, cookies, url.protocol === 'https:', request.headers.get('user-agent'));
		redirect(303, '/');
	}
};
