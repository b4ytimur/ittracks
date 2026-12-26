import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { galleryItem, PACK_OF } from '#lib/gallery/index.ts';
import { bringsLine } from '#lib/packs.ts';
import { missingPacks, takePacks, undoPack, unitsWith } from '#lib/server/packs.ts';
import { getUnits } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { addTemplate, addedAnswer, readAddForm } from '#lib/server/repo/templates.ts';
import { getSavedTemplate, removeSavedTemplate } from '#lib/server/repo/saved-templates.ts';
import { db } from '#lib/server/db/index.ts';
import { task } from '#lib/server/db/schema.ts';
import { listHabits } from '#lib/server/repo/habits.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import type { TemplateFile } from '#lib/template.ts';
import type { Actions, PageServerLoad } from './$types';
import { lockable, lockActions, names, planOf, privatePath } from '#lib/server/withhold.ts';

/** The packs a template brings that the account hasn't taken: a ready-made one's, or those a saved file names. */
const packsFor = (accountId: string, slug: string) =>
	missingPacks(accountId, PACK_OF[slug] ? [PACK_OF[slug]] : (getSavedTemplate(accountId, slug)?.template.packs ?? []));

/** A ready-made template, or one you saved (by its id): `mine` says which. */
function find(accountId: string, slug: string): { template: TemplateFile; mine: boolean } | null {
	const pack = PACK_OF[slug] ? packsFor(accountId, slug)[0] : undefined;
	const builtIn = galleryItem(slug, pack ? unitsWith(accountId, pack.id) : getUnits(accountId));
	if (builtIn) return { template: builtIn.template, mine: false };
	const saved = getSavedTemplate(accountId, slug);
	return saved ? { template: saved.template, mine: true } : null;
}

export const load: PageServerLoad = lockable(({ locals, params, cookies, url }) => {
	const accountId = locals.account!.id;
	const item = find(accountId, params.slug);
	if (!item) error(404, 'Template not found');
	// One kept from a private habit asks for the passcode first, as the habit's own pages do.
	if (item.mine && names(planOf(locals), item.template)) redirect(303, privatePath(url));
	const namesOf = (rows: { id: string; name: string }[]) => rows.filter((r) => !planOf(locals)?.ids.has(r.id)).map((r) => r.name.trim().toLowerCase());
	return {
		slug: params.slug,
		template: item.template,
		mine: item.mine,
		/** The packs that come with it, when they aren't there yet, in words. */
		brings: bringsLine(packsFor(accountId, params.slug)),
		saved: url.searchParams.has('saved'),
		libraryNames: namesOf(
			db.select({ id: task.id, name: task.name }).from(task).where(and(eq(task.accountId, accountId), isNull(task.parentTaskId), eq(task.archived, false))).all()
		),
		habitNames: namesOf(listHabits(accountId)),
		areaNames: namesOf(listAreas(accountId)),
		/** Your Areas, to pick the one it goes in. */
		areas: listAreas(accountId).map(({ id, name }) => ({ id, name })),
		today: userToday(accountId, cookies.get('tz'))
	};
}, { asIs: (d) => (d.mine ? [] : ['template', 'brings']) });

export const actions: Actions = lockActions({
	add: async ({ request, locals, params, cookies }) => {
		const accountId = locals.account!.id;
		// First, so its Tasks find their units and tags; taken out again when the habit isn't added.
		const brings = packsFor(accountId, params.slug);
		const taken = takePacks(accountId, brings.map((p) => p.id));
		const item = find(accountId, params.slug);
		if (!item) error(404, 'Template not found');
		const add = readAddForm(await request.formData(), item.template);
		const r = addTemplate(accountId, add.tpl, { today: userToday(accountId, cookies.get('tz')), ...add });
		if ('error' in r) {
			if (taken) undoPack(accountId, taken);
			return fail(400, { error: r.error });
		}
		return { added: addedAnswer(r, add.tpl.view, taken, brings.map((p) => p.name)) };
	},
	/** Take a template you saved out of your templates, with Undo (the Gallery's restore). The habits added from it stay. */
	delete: ({ locals, params }) => {
		const removed = removeSavedTemplate(locals.account!.id, params.slug);
		if (!removed) return fail(404, { error: 'That template is already gone from your templates.' });
		return { removed };
	}
});
