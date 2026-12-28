import { error, fail, redirect } from '@sveltejs/kit';
import { keepShared, shareContext, shareField, sharedFile, shareStartFor } from '#lib/server/share.ts';
import { saveTemplate } from '#lib/server/repo/saved-templates.ts';
import { describeSchedule } from '#lib/describe.ts';
import { userToday } from '#lib/server/today.ts';
import type { Actions, PageServerLoad } from './$types';
import { lockable, lockActions, seenOf } from '#lib/server/withhold.ts';

export const load: PageServerLoad = lockable(({ locals, params, cookies }) => {
	const sc = shareContext(locals.account!.id, params.id, seenOf(locals));
	if (!sc) error(404, 'Not found');
	return {
		id: params.id,
		today: userToday(locals.account!.id, cookies.get('tz')),
		name: sc.habit.name,
		direction: sc.habit.direction,
		schedule: describeSchedule(sc.habit.schedule, undefined, sc.habit.variants),
		ctx: sc.ctx,
		metrics: sc.metrics,
		variants: sc.habit.variants.map((v) => ({ id: v.id, name: v.name })),
		poolNames: sc.poolNames,
		inside: sc.inside,
		/** What the page starts with: what was sent last, else the habit's own start. */
		start: shareStartFor(locals.account!.id, params.id, sc)
	};
});

export const actions: Actions = lockActions({
	/** The file as it would go out. */
	preview: async ({ locals, params, request }) => {
		const r = sharedFile(locals.account!.id, params.id, shareField(await request.formData()), seenOf(locals));
		return 'error' in r ? fail(r.status, { error: r.error }) : { file: JSON.stringify(r.file) };
	},
	/** Keep the template in your templates, in the Gallery, instead of downloading it: the same file. */
	save: async ({ locals, params, request }) => {
		const accountId = locals.account!.id;
		const r = sharedFile(accountId, params.id, shareField(await request.formData()), seenOf(locals));
		if ('error' in r) return fail(r.status, { error: r.error });
		keepShared(accountId, params.id, r.form, seenOf(locals));
		redirect(303, `/gallery/${saveTemplate(accountId, r.file)}?saved=1`);
	},
	/**
	 * Keep the habit as a template in one press, from its ⋯ (a form posting here): what this page starts with, no
	 * questions. The Share page stays for questions and the download.
	 */
	keep: ({ locals, params }) => {
		const accountId = locals.account!.id;
		const sc = shareContext(accountId, params.id, seenOf(locals));
		if (!sc) error(404, 'Not found');
		const r = sharedFile(accountId, params.id, shareStartFor(accountId, params.id, sc), seenOf(locals));
		if ('error' in r) return fail(r.status, { error: r.error });
		redirect(303, `/gallery/${saveTemplate(accountId, r.file)}?saved=1`);
	}
});
