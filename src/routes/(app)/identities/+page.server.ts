import { fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '#lib/server/db/index.ts';
import { habit, habitIdentity, identity } from '#lib/server/db/schema.ts';
import { listHabits } from '#lib/server/repo/habits.ts';
import { userToday } from '#lib/server/today.ts';
import {
	identityFor,
	listIdentities,
	orderIdentities,
	deleteIdentity,
	identityVotes,
	renameIdentity,
	restoreIdentity,
	unaddIdentity
} from '#lib/server/repo/identities.ts';
import type { Actions, PageServerLoad } from './$types';
import { lockable, lockActions } from '#lib/server/withhold.ts';

export const load: PageServerLoad = lockable(({ locals, cookies }) => ({
	identities: identityVotes(locals.account!.id, userToday(locals.account!.id, cookies.get('tz')), locals.privacy?.locked),
	/** Every habit that isn't archived, for + Habit under a sentence. */
	habits: listHabits(locals.account!.id).map((h) => ({ id: h.id, name: h.name }))
}));

const statementOf = (f: FormData) => String(f.get('statement') ?? '').trim().slice(0, 120);

/** The identity and the habit named, when both are the account's. */
function pairOf(accountId: string, f: FormData): { identityId: string; habitId: string } | null {
	const identityId = String(f.get('id') ?? '');
	const habitId = String(f.get('habit') ?? '');
	const mineI = db.select({ id: identity.id }).from(identity).where(and(eq(identity.id, identityId), eq(identity.accountId, accountId))).get();
	const mineH = db.select({ id: habit.id }).from(habit).where(and(eq(habit.id, habitId), eq(habit.accountId, accountId))).get();
	return mineI && mineH ? { identityId, habitId } : null;
}

export const actions: Actions = lockActions({
	add: async ({ request, locals }) => {
		const statement = statementOf(await request.formData());
		if (!statement) return fail(400, { error: 'Write the identity as a sentence about who you want to be.' });
		const before = new Set(listIdentities(locals.account!.id).map((i) => i.id));
		const id = identityFor(locals.account!.id, statement);
		// One that was there already is not new, so its Undo would delete it.
		return { added: before.has(id) ? null : id };
	},
	order: async ({ request, locals }) => {
		orderIdentities(locals.account!.id, String((await request.formData()).get('ids') ?? '').split(',').slice(0, 500));
	},
	rename: async ({ request, locals }) => {
		const f = await request.formData();
		const statement = statementOf(f);
		if (!statement) return fail(400, { error: 'An identity needs a sentence.' });
		// Another one says it already: refused as adding it is, so two never read the same.
		return { taken: !renameIdentity(locals.account!.id, String(f.get('id')), statement) };
	},
	delete: async ({ request, locals }) => {
		const deleted = deleteIdentity(locals.account!.id, String((await request.formData()).get('id')));
		return deleted ? { deleted } : fail(404, { error: 'No such identity' });
	},
	/** The Undo of an Add: refused while a habit has it, since the Add gave it none. */
	unadd: async ({ request, locals }) => ({ kept: !unaddIdentity(locals.account!.id, String((await request.formData()).get('id'))) }),
	restore: async ({ request, locals }) => {
		const p = z
			.object({ id: z.string().uuid(), statement: z.string().min(1).max(120), sortOrder: z.number().int(), habitIds: z.array(z.string()).max(2000) })
			.safeParse(JSON.parse(String((await request.formData()).get('deleted'))));
		if (!p.success) return fail(400, { error: 'Not an identity' });
		restoreIdentity(locals.account!.id, p.data);
	},
	/** A habit stands for this identity now, as picking it under Identity on the habit's page does. */
	link: async ({ request, locals }) => {
		const pair = pairOf(locals.account!.id, await request.formData());
		if (!pair) return fail(404, { error: 'Not saved: that habit or identity is gone. The list shows them as they are now.' });
		db.insert(habitIdentity).values(pair).onConflictDoNothing().run();
		return {};
	},
	/** The habit no longer stands for it. Its logs stay. */
	unlink: async ({ request, locals }) => {
		const pair = pairOf(locals.account!.id, await request.formData());
		if (!pair) return fail(404, { error: 'Not saved: that habit or identity is gone. The list shows them as they are now.' });
		db.delete(habitIdentity).where(and(eq(habitIdentity.habitId, pair.habitId), eq(habitIdentity.identityId, pair.identityId))).run();
		return {};
	}
});
