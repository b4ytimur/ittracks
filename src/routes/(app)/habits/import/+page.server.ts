// Import a template file: the browser reads the file (or its pasted text) and shows what it adds, with its
// questions, as the Gallery does; adding sends the file back with the answers.
import { fail } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { task } from '#lib/server/db/schema.ts';
import { listHabits } from '#lib/server/repo/habits.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import { addTemplate, addedAnswer, readAddForm } from '#lib/server/repo/templates.ts';
import { userToday } from '#lib/server/today.ts';
import { getPacks } from '#lib/server/settings.ts';
import { missingPacks, takePacks, undoPack } from '#lib/server/packs.ts';
import { checkTemplate } from '#lib/template.ts';
import type { Actions, PageServerLoad } from './$types';
import { lockable, lockActions } from '#lib/server/withhold.ts';

export const load: PageServerLoad = lockable(({ locals, cookies }) => {
	const accountId = locals.account!.id;
	const names = (rows: { name: string }[]) => rows.map((r) => r.name.trim().toLowerCase());
	return {
		today: userToday(accountId, cookies.get('tz')),
		libraryNames: names(
			db.select({ name: task.name }).from(task).where(and(eq(task.accountId, accountId), isNull(task.parentTaskId), eq(task.archived, false))).all()
		),
		habitNames: names(listHabits(accountId)),
		areaNames: names(listAreas(accountId)),
		/** Packs taken already: a file's other packs come with it. */
		packs: getPacks(accountId)
	};
});

export const actions: Actions = lockActions({
	add: async ({ request, locals, cookies }) => {
		const accountId = locals.account!.id;
		const f = await request.formData();
		const text = String(f.get('template') ?? '');
		if (!text) return fail(400, { error: 'Pick a template file, or paste its text.' });
		const checked = checkTemplate(text);
		if (!checked.ok) return fail(400, { error: checked.why });
		const add = readAddForm(f, checked.tpl);
		// The packs it names first, so its Tasks find their units and tags; taken out again when it isn't added.
		const brings = missingPacks(accountId, checked.tpl.packs).map((p) => p.name);
		const taken = takePacks(accountId, checked.tpl.packs);
		const r = addTemplate(accountId, add.tpl, { today: userToday(accountId, cookies.get('tz')), ...add });
		if ('error' in r) {
			if (taken) undoPack(accountId, taken);
			return fail(400, { error: r.error });
		}
		return { added: addedAnswer(r, add.tpl.view, taken, brings) };
	}
});
