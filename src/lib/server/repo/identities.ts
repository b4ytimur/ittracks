import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { craving, habit, habitIdentity, identity, occurrence } from '../db/schema';
import { getViews, saveViews } from '../settings';
import { weekStart } from '#lib/engine/dates.ts';
import type { ViewState } from '#lib/views.ts';

export function listIdentities(accountId: string) {
	return db
		.select({ id: identity.id, statement: identity.statement })
		.from(identity)
		.where(eq(identity.accountId, accountId))
		.orderBy(asc(identity.sortOrder), asc(identity.createdAt))
		.all();
}

export function addIdentity(accountId: string, statement: string) {
	const id = randomUUID();
	const count = listIdentities(accountId).length;
	db.insert(identity).values({ id, accountId, statement, sortOrder: count }).run();
	return id;
}

/** Two statements are one identity when they read the same, whatever the case or the spaces around them. */
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Find an Identity by its exact statement, or create it. Used by template import. */
export function identityFor(accountId: string, statement: string) {
	const hit = listIdentities(accountId).find((i) => same(i.statement, statement));
	return hit?.id ?? addIdentity(accountId, statement);
}

/** Change an identity's sentence: false, and nothing changed, when another one already says it (as adding it finds that one). */
export function renameIdentity(accountId: string, id: string, statement: string): boolean {
	const all = listIdentities(accountId);
	if (all.some((i) => i.id !== id && same(i.statement, statement))) return false;
	const was = all.find((i) => i.id === id)?.statement;
	db.transaction((tx) => {
		tx.update(identity)
			.set({ statement })
			.where(and(eq(identity.id, id), eq(identity.accountId, accountId)))
			.run();
		if (was !== undefined && was !== statement) rewordInViews(accountId, was, statement);
	});
	return true;
}

/** Views the app made are kept to an identity by its sentence: they follow the new one, or they would find nothing from then on. */
function rewordInViews(accountId: string, was: string, statement: string) {
	const v = getViews(accountId);
	let found = false;
	const said = (s: ViewState): ViewState => {
		if (s.identity !== was) return s;
		found = true;
		return { ...s, identity: statement };
	};
	const each = (r: Record<string, ViewState>) => Object.fromEntries(Object.entries(r).map(([p, s]) => [p, said(s)]));
	const next = { ...v, defaults: each(v.defaults), last: each(v.last), saved: v.saved.map((s) => ({ ...s, state: said(s.state) })) };
	if (found) saveViews(accountId, next);
}

/** Put them in this order; any not named keep theirs after these. */
export function orderIdentities(accountId: string, ids: string[]) {
	const own = listIdentities(accountId).map((i) => i.id);
	const next = [...ids.filter((id, i) => own.includes(id) && ids.indexOf(id) === i), ...own.filter((id) => !ids.includes(id))];
	db.transaction((tx) => next.forEach((id, sortOrder) => tx.update(identity).set({ sortOrder }).where(and(eq(identity.id, id), eq(identity.accountId, accountId))).run()));
}

export interface DeletedIdentity {
	id: string;
	statement: string;
	sortOrder: number;
	habitIds: string[];
}

/** Delete an identity and say what it was, so it can be put back. */
export function deleteIdentity(accountId: string, id: string): DeletedIdentity | null {
	return db.transaction((tx) => {
		const row = tx.select().from(identity).where(and(eq(identity.id, id), eq(identity.accountId, accountId))).get();
		if (!row) return null;
		const habitIds = tx.select({ id: habitIdentity.habitId }).from(habitIdentity).where(eq(habitIdentity.identityId, id)).all().map((x) => x.id);
		tx.delete(identity).where(eq(identity.id, id)).run();
		return { id, statement: row.statement, sortOrder: row.sortOrder, habitIds };
	});
}

/** The Undo of an Add, which gave it no habits: false, and it stays, when a habit has it by now (an Undo of a Delete gave it one). */
export function unaddIdentity(accountId: string, id: string): boolean {
	if (db.select().from(habitIdentity).where(eq(habitIdentity.identityId, id)).get()) return false;
	deleteIdentity(accountId, id);
	return true;
}

/** Put a deleted identity back with its habits. One that says the same by now (added since) gets its habits instead, so two never read the same. */
export function restoreIdentity(accountId: string, d: DeletedIdentity) {
	db.transaction((tx) => {
		const twin = tx.select({ id: identity.id, statement: identity.statement }).from(identity).where(eq(identity.accountId, accountId)).all().find((i) => i.id !== d.id && same(i.statement, d.statement));
		const id = twin?.id ?? d.id;
		if (!twin) tx.insert(identity).values({ id, accountId, statement: d.statement, sortOrder: d.sortOrder }).onConflictDoNothing().run();
		if (!tx.select({ id: identity.id }).from(identity).where(and(eq(identity.id, id), eq(identity.accountId, accountId))).get()) return;
		const own = new Set(tx.select({ id: habit.id }).from(habit).where(eq(habit.accountId, accountId)).all().map((h) => h.id));
		for (const habitId of d.habitIds) if (own.has(habitId)) tx.insert(habitIdentity).values({ habitId, identityId: id }).onConflictDoNothing().run();
	});
}

export interface IdentityVotes {
	id: string;
	statement: string;
	/** The habits that stand for it, with their own votes this week. */
	habits: { id: string; name: string; week: number }[];
	week: number;
	total: number;
}

/**
 * Each done Occurrence of a linked build habit is one vote, at any level.
 * Each craving resisted on a linked break habit is one vote too. `without`: habits kept from the page, which count for nothing.
 */
export function identityVotes(accountId: string, today: string, without?: ReadonlySet<string>): IdentityVotes[] {
	const ids = listIdentities(accountId);
	if (!ids.length) return [];
	const links = db
		.select({ identityId: habitIdentity.identityId, habitId: habit.id, name: habit.name })
		.from(habitIdentity)
		.innerJoin(habit, eq(habitIdentity.habitId, habit.id))
		.where(and(eq(habit.accountId, accountId), eq(habit.archived, false)))
		.all()
		.filter((l) => !without?.has(l.habitId));
	const habitIds = [...new Set(links.map((l) => l.habitId))];
	const votes = habitIds.length
		? [
				...db
					.select({ habitId: occurrence.habitId, date: occurrence.date })
					.from(occurrence)
					.where(and(inArray(occurrence.habitId, habitIds), eq(occurrence.status, 'done')))
					.all(),
				...db
					.select({ habitId: craving.habitId, date: craving.date })
					.from(craving)
					.where(inArray(craving.habitId, habitIds))
					.all()
			]
		: [];
	const monday = weekStart(today);
	const inWeek = (v: typeof votes) => v.filter((x) => x.date >= monday && x.date <= today).length;
	return ids.map((i) => {
		const mine = links.filter((l) => l.identityId === i.id);
		const v = votes.filter((x) => mine.some((l) => l.habitId === x.habitId));
		return {
			...i,
			habits: mine.map((l) => ({ id: l.habitId, name: l.name, week: inWeek(v.filter((x) => x.habitId === l.habitId)) })),
			week: inWeek(v),
			total: v.length
		};
	});
}

/** Identity statements per Habit, for showing on cards. */
export function identitiesByHabit(accountId: string): Map<string, string[]> {
	const rows = db
		.select({ habitId: habitIdentity.habitId, statement: identity.statement })
		.from(habitIdentity)
		.innerJoin(identity, eq(habitIdentity.identityId, identity.id))
		.where(eq(identity.accountId, accountId))
		.all();
	const out = new Map<string, string[]>();
	for (const r of rows) out.set(r.habitId, [...(out.get(r.habitId) ?? []), r.statement]);
	return out;
}


