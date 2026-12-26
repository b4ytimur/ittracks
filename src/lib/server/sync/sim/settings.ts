// Edits to the settings, made from their rules: a new setting is in the simulation from then on.
import type Database from 'better-sqlite3';
import { SETTINGS, type SettingRule } from '#lib/sync/manifest.ts';
import { ACCOUNT } from './world';

type Obj = Record<string, unknown>;
interface Place {
	path: string[];
	rule: SettingRule;
}
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const placesIn = (rules: Record<string, SettingRule>, path: string[] = []): Place[] =>
	Object.entries(rules).flatMap(([k, rule]) => (typeof rule === 'object' && 'parts' in rule ? placesIn(rule.parts, [...path, k]) : [{ path: [...path, k], rule }]));

/** Every setting: one with a value of its own, or one with things in it. */
export const PLACES = placesIn(SETTINGS);
const isLocal = (p: Place) => typeof p.rule === 'object' && 'local' in p.rule;
export const isSynced = (place: number) => !isLocal(PLACES[place]);
export const isIn = (rules: Record<string, SettingRule>, place: number) => PLACES[place].path[0] in rules;

/** What the app of the simulation takes for granted where nothing is stored. */
const ASSUMED: Obj = { weightUnit: 'kg', pinned: [], dayNote: false, taskTypes: [{ key: 'given', n: 0 }], views: { template: 'standard', open: {}, saved: [], today: { done: 'keep', order: [] } }, stats: { boards: [], open: 'last', headlines: {} } };
const fill = (assumed: Obj, raw: Obj): Obj => ({ ...assumed, ...raw, ...Object.fromEntries(Object.entries(assumed).flatMap(([k, v]) => (isObject(v) && isObject(raw[k]) ? [[k, fill(v, raw[k])]] : []))) });

/** The settings as that app reads them. Like the real one, it leaves out what points at a view that is gone. */
export function readSettings(raw: Obj): Obj {
	const s = fill(ASSUMED, raw);
	const { open, saved, ...views } = s.views as { open: Obj; saved: { id: string }[] };
	const there = Array.isArray(saved) ? saved : [];
	return { ...s, views: { ...views, saved, open: Object.fromEntries(Object.entries(open).filter(([, v]) => typeof v !== 'string' || there.some((x) => x.id === v))) } };
}

/** What every device starts with. */
export const START_SETTINGS: Obj = { packs: [], views: { template: 'compact', saved: [{ id: 'k1', n: 1 }, { id: 'k2', n: 2 }], open: { k1: 'k1' } }, stats: { seeded: true } };

/** Changes one setting and saves them all, with what was assumed written out, as the app does. */
export function change(s: Database.Database, place: number, id: number, v: number | null): void {
	const row = s.prepare('SELECT data FROM settings WHERE account_id = ?').get(ACCOUNT) as { data: string } | undefined;
	const data = readSettings(row ? (JSON.parse(row.data) as Obj) : {});
	const { path, rule } = PLACES[place];
	let at = data;
	for (const k of path.slice(0, -1)) at = at[k] = isObject(at[k]) ? { ...(at[k] as Obj) } : {};
	const last = path.at(-1)!;
	const key = `k${id % 4}`;
	if (rule === 'whole' || isLocal(PLACES[place])) at[last] = v === null ? undefined : v % 2 ? { n: v } : [v];
	else if (rule === 'keys') {
		const was = isObject(at[last]) ? (at[last] as Obj) : {};
		// A page opens with a saved view, by its id.
		at[last] = { ...was, [key]: v === null ? undefined : v % 2 ? v : `k${v % 4}` };
	} else if (typeof rule === 'object' && 'items' in rule) {
		const list = Array.isArray(at[last]) ? (at[last] as Obj[]) : [];
		const rest = list.filter((x) => x[rule.items] !== key);
		const n = list.findIndex((x) => x[rule.items] === key);
		// Odd: changed where it is, or added at the end. Even: moved to the front.
		if (v !== null) rest.splice(v % 2 ? (n < 0 ? rest.length : n) : 0, 0, { [rule.items]: key, n: v });
		at[last] = rest;
	}
	s.prepare('INSERT INTO settings (account_id, data) VALUES (?, ?) ON CONFLICT DO UPDATE SET data = excluded.data').run(ACCOUNT, JSON.stringify(data));
}
