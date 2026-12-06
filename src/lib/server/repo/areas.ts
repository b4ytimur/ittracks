import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../db';
import { area, habit, task } from '../db/schema';
import { AREA_COLORS } from '#lib/area-colors.ts';
import { getSettings, getViews, saveSettings, saveViews } from '../settings';
import type { ViewState } from '#lib/views.ts';

export interface AreaRow {
	id: string;
	name: string;
	color: string;
	icon: string;
}

/** The four a new account starts with: names and colours, no icon (an icon is yours to give). Accounts seeded before keep theirs. */
const STARTERS: Omit<AreaRow, 'id'>[] = [
	{ name: 'Fitness', color: '#65a30d', icon: '' },
	{ name: 'Learning', color: '#9333ea', icon: '' },
	{ name: 'Health', color: '#16a34a', icon: '' },
	{ name: 'Mind', color: '#0891b2', icon: '' }
];

/** The account's Areas in order. The starting four are created the first time. */
export function listAreas(accountId: string): AreaRow[] {
	if (!getSettings(accountId).areasSeeded) {
		db.transaction((tx) => {
			const any = tx.select({ id: area.id }).from(area).where(eq(area.accountId, accountId)).get();
			if (!any)
				STARTERS.forEach((a, i) => tx.insert(area).values({ id: randomUUID(), accountId, ...a, sortOrder: i }).run());
		});
		saveSettings(accountId, { areasSeeded: true });
	}
	return db
		.select({ id: area.id, name: area.name, color: area.color, icon: area.icon })
		.from(area)
		.where(eq(area.accountId, accountId))
		.orderBy(asc(area.sortOrder), asc(area.name))
		.all();
}

/** Find an Area by name (any case), for templates that suggest one. */
export function areaByName(accountId: string, name: string | null | undefined): string | null {
	if (!name) return null;
	return listAreas(accountId).find((a) => a.name.toLowerCase() === name.toLowerCase())?.id ?? null;
}

/** Find an Area by name, or add it at the end when `create` is set (a template's Area you don't have yet). */
export function areaFor(accountId: string, name: string | null | undefined, create: boolean): string | null {
	const found = areaByName(accountId, name);
	if (found || !create || !name?.trim()) return found;
	const all = listAreas(accountId);
	const id = randomUUID();
	db.insert(area)
		.values({ id, accountId, name: name.trim().slice(0, 40), color: AREA_COLORS[all.length % AREA_COLORS.length], icon: '', sortOrder: all.length })
		.run();
	return id;
}

const mine = (accountId: string, id: string) => and(eq(area.id, id), eq(area.accountId, accountId));
export const areaName = (v: string) => v.trim().slice(0, 40);
export const isColor = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

export function changeArea(accountId: string, id: string, values: { name?: string; color?: string; icon?: string }): boolean {
	if (values.name !== undefined && !areaName(values.name)) return false;
	if (values.color !== undefined && !isColor(values.color)) return false;
	const set = { ...values, ...(values.name !== undefined ? { name: areaName(values.name) } : {}) };
	return Object.keys(set).length > 0 && db.update(area).set(set).where(mine(accountId, id)).run().changes > 0;
}

/** Add an Area at the end. `existed`: there was one with that name, which is left as it is. */
export function addArea(accountId: string, name: string): { id: string; existed: boolean } | null {
	const had = areaByName(accountId, name);
	const id = had ?? areaFor(accountId, name, true);
	return id ? { id, existed: !!had } : null;
}

/** Put the Areas in this order. Areas left out keep their place after them. */
export function moveAreas(accountId: string, order: string[]) {
	const all = listAreas(accountId).map((a) => a.id);
	const next = [...order.filter((id) => all.includes(id)), ...all.filter((id) => !order.includes(id))];
	db.transaction((tx) => next.forEach((id, i) => tx.update(area).set({ sortOrder: i }).where(mine(accountId, id)).run()));
}

export interface DeletedArea {
	row: AreaRow & { sortOrder: number };
	habitIds: string[];
	taskIds: string[];
	/** The views that were kept to it, so putting it back puts it back in them: "default:today" for a page default, else a saved view's id. */
	views?: string[];
	/** Where it stood in each of those views' Areas, by the same key, so it goes back to its place. Undo data from before has none: it goes last. */
	at?: Record<string, number>;
}

/** Where a view stands in `DeletedArea.views`. */
const viewKey = (page: string) => `default:${page}`;

/**
 * Views kept to an Area forget it when it goes, so a view filtered on it doesn't show nothing; a view kept to it alone
 * shows every Area then. Says which views had it.
 */
function dropFromViews(accountId: string, id: string): { views: string[]; at: Record<string, number> } {
	const v = getViews(accountId);
	const had: string[] = [];
	const at: Record<string, number> = {};
	const drop = (key: string, s: ViewState): ViewState => {
		if (!s.areas.includes(id)) return s;
		had.push(key);
		at[key] = s.areas.indexOf(id);
		return { ...s, areas: s.areas.filter((x) => x !== id) };
	};
	const defaults = Object.fromEntries(Object.entries(v.defaults).map(([p, s]) => [p, drop(viewKey(p), s)]));
	const saved = v.saved.map((s) => ({ ...s, state: drop(s.id, s.state) }));
	if (had.length) saveViews(accountId, { ...v, defaults, saved });
	return { views: had, at };
}

/** The Area back in the views it was taken out of, at the place it had, where they are still there and don't have it already. */
function putBackInViews(accountId: string, id: string, keys: string[], at: Record<string, number> = {}) {
	if (!keys.length) return;
	const v = getViews(accountId);
	const put = (key: string, s: ViewState): ViewState => {
		if (!keys.includes(key) || s.areas.includes(id)) return s;
		const areas = [...s.areas];
		const i = at[key];
		areas.splice(Number.isInteger(i) && i >= 0 ? Math.min(i, areas.length) : areas.length, 0, id);
		return { ...s, areas };
	};
	saveViews(accountId, {
		...v,
		defaults: Object.fromEntries(Object.entries(v.defaults).map(([p, s]) => [p, put(viewKey(p), s)])),
		saved: v.saved.map((s) => ({ ...s, state: put(s.id, s.state) }))
	});
}

/** Delete an Area and say what it held, so it can be put back. Its habits and Tasks lose their Area, and views kept to it forget it. */
export function deleteArea(accountId: string, id: string): DeletedArea | null {
	const gone = db.transaction((tx) => {
		const row = tx.select().from(area).where(mine(accountId, id)).get();
		if (!row) return null;
		const habitIds = tx.select({ id: habit.id }).from(habit).where(eq(habit.areaId, id)).all().map((x) => x.id);
		const taskIds = tx.select({ id: task.id }).from(task).where(eq(task.areaId, id)).all().map((x) => x.id);
		tx.delete(area).where(mine(accountId, id)).run();
		return { row: { id: row.id, name: row.name, color: row.color, icon: row.icon, sortOrder: row.sortOrder }, habitIds, taskIds };
	});
	if (!gone) return null;
	const { views, at } = dropFromViews(accountId, id);
	return views.length ? { ...gone, views, at } : gone;
}

/** Put a deleted Area back with its id. Items given another Area since keep that one; the views it was taken out of have it again. */
export function restoreArea(accountId: string, d: DeletedArea) {
	const back = db.transaction((tx) => {
		tx.insert(area).values({ ...d.row, accountId }).onConflictDoNothing().run();
		if (!tx.select({ id: area.id }).from(area).where(mine(accountId, d.row.id)).get()) return false;
		if (d.habitIds.length) tx.update(habit).set({ areaId: d.row.id }).where(and(eq(habit.accountId, accountId), inArray(habit.id, d.habitIds), isNull(habit.areaId))).run();
		if (d.taskIds.length) tx.update(task).set({ areaId: d.row.id }).where(and(eq(task.accountId, accountId), inArray(task.id, d.taskIds), isNull(task.areaId))).run();
		return true;
	});
	if (back) putBackInViews(accountId, d.row.id, d.views ?? [], d.at);
}
