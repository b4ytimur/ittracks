import { fail, redirect } from '@sveltejs/kit';
import { accountCount, checkPassword, startSession } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (accountCount() === 0) redirect(303, '/setup');
	if (locals.account) redirect(303, '/');
};

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const id = await checkPassword(username, String(form.get('password') ?? ''));
		if (id === 'no-password')
			return fail(400, {
				error: 'This data came from the ittracks app and has no password yet. On the server, run: docker compose exec ittracks node scripts/set-password.mjs',
				field: 'password',
				username,
				forgot: false
			});
		// A forgotten password is set again on the server; the page says how (src/routes/login/+page.svelte).
		if (!id) return fail(400, { error: 'Wrong username or password.', field: 'password', username, forgot: true });
		startSession(id, cookies, url.protocol === 'https:');
		redirect(303, '/');
	}
};
