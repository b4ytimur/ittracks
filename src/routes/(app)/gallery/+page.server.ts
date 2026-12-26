import { fail } from '@sveltejs/kit';
import { listGallery, PACK_OF } from '#lib/gallery/index.ts';
import { packById } from '#lib/packs.ts';
import { getPacks, getUnits } from '#lib/server/settings.ts';
import { listSavedTemplates, putBackSavedTemplate } from '#lib/server/repo/saved-templates.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import { listHabits } from '#lib/server/repo/habits.ts';
import type { TemplateFile } from '#lib/template.ts';
import type { Actions, PageServerLoad } from './$types';
import { lockable, lockActions, names, planOf } from '#lib/server/withhold.ts';

/** What a Gallery card shows and the filters read. */
const card = (slug: string, t: TemplateFile, packs: readonly string[]) => ({
	slug,
	name: t.name,
	description: t.description,
	direction: t.habit.direction,
	category: t.meta?.category ?? 'Other',
	daysPerWeek: t.meta?.daysPerWeek ?? null,
	minutesPerDay: t.meta?.minutesPerDay ?? null,
	equipment: t.meta?.equipment ?? [],
	/** Habits that come inside it (a whole program). */
	inside: t.children.length,
	/** Questions it asks; Add on its row answers them with their suggestions. */
	asks: t.questions.length,
	/** The starter packs it brings. */
	packs: [...packs]
});

export const load: PageServerLoad = lockable(({ locals, url }) => {
	const accountId = locals.account!.id;
	// Opened from a pack's chip on an empty Today: only that pack's habits, and a way to take the pack alone.
	const pack = packById(url.searchParams.get('pack') ?? '');
	return {
		/** Saved from your own habits, newest first; one that names a private habit waits until they show. */
		yours: listSavedTemplates(accountId).filter((s) => !names(planOf(locals), s.template)).map((s) => card(s.id, s.template, s.template.packs)),
		items: listGallery(getUnits(accountId)).map(({ slug, template }) => card(slug, template, PACK_OF[slug] ? [PACK_OF[slug]] : template.packs)),
		pack: pack ? { id: pack.id, name: pack.name, brings: pack.brings, taken: getPacks(accountId).includes(pack.id) } : null,
		/** For the box at the end, and whether there are habits to keep as templates. */
		areas: listAreas(accountId).map((a) => ({ id: a.id, name: a.name })),
		habitCount: listHabits(accountId).length
	};
}, { asIs: () => ['items', 'pack'] });

export const actions: Actions = lockActions({
	/** Put back a template removed from your templates (its Undo). */
	restore: async ({ request, locals }) => {
		let raw: unknown = null;
		try {
			raw = JSON.parse(String((await request.formData()).get('row') ?? ''));
		} catch {
			/* checked below */
		}
		const r = putBackSavedTemplate(locals.account!.id, raw);
		return 'error' in r ? fail(400, r) : { restored: r.name };
	}
});
