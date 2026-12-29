// One change to the settings at a time: the fields it sets, checked against what they were, so a
// page left open never overwrites what another one changed. Says exactly what it changed, so its
// Undo can put that back.
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { checkSettings, cleanSettings } from '#lib/rules/settings.ts';
import { KINDS, type Kind } from '#lib/detail/sections.ts';
import { firstError } from '#lib/forms.ts';
import { merge } from '#lib/merge.ts';
import { MOST_REST, OPENS } from '#lib/log/guide.ts';
import { groupingList, groupingsProblem } from '#lib/groupings.ts';
import { PLAIN_TASK_TYPES, taskTypeSchema } from '#lib/task-types.ts';
import { kindsProblem, unitKinds, unitTable, unitWord } from '#lib/units.ts';
import { COLOURS, HEX, PATTERNS, ROUNDS, SHADOW_DEPTHS, type Colour } from '#lib/themes/model.ts';
import { MAX_THEMES, MINE, NAME_MAX } from '#lib/themes/custom.ts';
import { PRESETS, STONE } from '#lib/themes/presets.ts';
import { db } from './db';
import { metric, task } from './db/schema';
import { renameRanges } from './repo/ranges';
import { getGroupings, getKinds, getNewLines, getPacks, getSettings, getTaskTypes, keepInFirst, saveSettings, type Settings } from './settings';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Pick a time as HH:MM, from 00:00 to 23:59.');

// A theme of your own, as custom.ts makes it: every colour a #rrggbb, every name one the model has.
const hex = z.string().regex(HEX, 'A colour is written #rrggbb.');
const picked = z.partialRecord(z.enum(COLOURS as [Colour, ...Colour[]]), hex);
const keys = z.object({ page: hex, card: hex, text: hex, accent: hex }).strict();
const key = z.enum(['page', 'card', 'text', 'accent']);
const themeMode = z.object({ keys, set: picked, inh: picked, lock: z.partialRecord(key, z.boolean()).optional(), sug: z.partialRecord(key, z.literal(true)).optional() }).strict();
const ground = z.object({ pattern: z.enum(PATTERNS), grain: z.boolean(), corners: z.boolean(), dust: z.boolean(), shadows: z.enum(SHADOW_DEPTHS), round: z.enum(ROUNDS) }).strict();
const baseMode = z.object({ keys, set: picked }).strict();
const customTheme = z
	.object({
		id: z.string().regex(MINE),
		name: z.string().max(NAME_MAX, `A theme’s name is ${NAME_MAX} characters at most.`),
		fromId: z.enum(PRESETS.map((p) => p.id) as [string, ...string[]]),
		fromName: z.string().max(NAME_MAX),
		min: z.number().min(4.5).max(7).optional(),
		plain: z.boolean().optional(),
		ground: ground.optional(),
		base: z.object({ light: baseMode, dark: baseMode }).strict(),
		light: themeMode,
		dark: themeMode
	})
	.strict();

export const settingsFields = z
	.object({
		/** Null goes back to not set. */
		dayStart: hhmm.nullable(),
		ranges: z.array(z.object({ name: z.string().trim().min(1, 'Give each part of the day a name').max(40), start: hhmm, end: hhmm })).max(12, 'At most 12 parts of the day'),
		pastDays: z.number().int().nullable(),
		nudgeYesterday: z.boolean(),
		dayNote: z.boolean(),
		/** Minutes of focus a day; null: no goal. */
		focusGoal: z.number('A goal is a time, such as 4 h.').int().min(1, 'A goal is at least a minute.').max(1440, 'A day has 24 hours.').nullable(),
		guidedSetup: z.boolean(),
		units: unitKinds,
		groupings: groupingList,
		taskTypes: z.array(taskTypeSchema).max(60),
		hints: z.array(z.string().max(40)).max(200),
		detail: z.partialRecord(z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]), z.array(z.string().max(20)).max(20)),
		newLines: z.partialRecord(z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]), z.array(z.string().max(20)).max(20)),
		logLayouts: z.record(z.uuid(), z.literal('all')).refine((x) => Object.keys(x).length <= 1000, 'Too many layouts'),
		logGuides: z.record(z.uuid(), z.object({ open: z.enum(OPENS), rest: z.number().int().min(0).max(MOST_REST) }).strict()).refine((x) => Object.keys(x).length <= 1000, 'Too many logs that lead'),
		/** Null goes back to Stone, as the device is, and none of your own. */
		theme: z.string().max(20).nullable(),
		scheme: z.enum(['device', 'light', 'dark']).nullable(),
		themes: z.array(customTheme).max(MAX_THEMES, `At most ${MAX_THEMES} themes of your own.`).nullable()
	})
	.partial()
	.strict();
export type SettingsSet = z.infer<typeof settingsFields>;

export const settingsPatch = z.object({
	set: settingsFields,
	was: z.record(z.string(), z.unknown()),
	/** Parts of the day by their old name, when one was renamed: its habits go with it. */
	renames: z.record(z.string(), z.string()).default({}),
	/** Units by their old name, when one was renamed: the fields written that way go with it. */
	unitRenames: z.record(z.string(), z.string()).default({}),
	/** An Undo: of the look (LOOK) it takes back what still stands, and leaves what was changed since. */
	undo: z.boolean().default(false)
});

/** Themes are saved as one list, and the look's three lines belong together: an Undo of one act must not trip over a later one. */
const LOOK: (keyof SettingsSet)[] = ['theme', 'scheme', 'themes'];

export type SettingsResult = { was: SettingsSet; now: SettingsSet; renames: Record<string, string>; unitRenames: Record<string, string> } | { error: string } | { moved: string[] };

/** The account's fields written in this unit. */
const writtenIn = (accountId: string, unit: string) => and(sql`lower(trim(${metric.unit})) = ${unitWord(unit)}`, inArray(metric.taskId, db.select({ id: task.id }).from(task).where(eq(task.accountId, accountId))));
const fieldsIn = (accountId: string, unit: string) => db.select({ id: metric.id }).from(metric).where(writtenIn(accountId, unit)).all();

/** Fields written in a unit's old name get its new one. Their values mean the same. */
function renameUnits(accountId: string, renames: [string, string][]) {
	for (const [from, to] of renames) db.update(metric).set({ unit: to }).where(writtenIn(accountId, from)).run();
}

const ordered = (v: unknown): string =>
	JSON.stringify(v ?? null, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** Task types without the plain ones, which are always there. */
export const ownTypes = (accountId: string) => getTaskTypes(accountId).filter((t) => !PLAIN_TASK_TYPES.some((p) => p.key === t.key));

/** The settings as this patch reads them: units and groupings as the account has them, also before any were stored. */
export function settingsNow(accountId: string): Settings {
	const cur: Settings = { ...getSettings(accountId), units: getKinds(accountId), groupings: getGroupings(accountId), taskTypes: ownTypes(accountId) };
	cur.hints ??= [];
	cur.detail ??= {};
	cur.logLayouts ??= {};
	cur.logGuides ??= {};
	cur.newLines = getNewLines(cur);
	// Unset reads as Stone, as the device is, and none of your own, as the page that sends `was` reads it.
	cur.theme ??= STONE;
	cur.scheme ??= 'device';
	cur.themes ??= [];
	cur.focusGoal ??= null;
	return cur;
}

export function patchSettings(accountId: string, body: unknown): SettingsResult {
	const parsed = settingsPatch.safeParse(body);
	if (!parsed.success) return { error: firstError(parsed.error) };
	const p = parsed.data;
	const cur = settingsNow(accountId);
	if (!Object.keys(p.set).length) return { error: 'Nothing to change' };
	let moved = (Object.keys(p.set) as (keyof SettingsSet)[]).filter((k) => ordered(cur[k]) !== ordered(p.was[k]) && ordered(cur[k]) !== ordered(p.set[k]));
	const changedSince = moved;
	// Themes changed from the same start: changes to different themes, or different parts of one, both stay.
	if (moved.includes('themes')) {
		const both = merge(p.was.themes, p.set.themes, cur.themes);
		const themes = settingsFields.shape.themes.safeParse(both.value);
		if (themes.success && (p.undo || !both.clash)) {
			p.set.themes = themes.data;
			moved = moved.filter((k) => k !== 'themes');
		}
	}
	const later = p.undo ? moved.filter((k) => LOOK.includes(k)) : [];
	if (later.length && later.length < Object.keys(p.set).length) {
		for (const k of later) delete p.set[k];
		moved = moved.filter((k) => !later.includes(k));
	}
	if (moved.length) return { moved };
	// All it takes back was changed since, so it would leave everything as it is: it says that.
	if (p.undo && changedSince.length && (Object.keys(p.set) as (keyof SettingsSet)[]).every((k) => ordered(p.set[k]) === ordered(cur[k]))) return { moved: changedSince };
	const twice = p.set.ranges?.find((r, i, all) => all.findIndex((x) => x.name.toLowerCase() === r.name.toLowerCase()) < i);
	if (twice) return { error: `Two parts of the day are called “${twice.name}”. Give each its own name.` };
	const wrong = (p.set.units && kindsProblem(p.set.units)) || (p.set.groupings && groupingsProblem(p.set.groupings));
	if (wrong) return { error: wrong };
	const next = { ...cur, ...p.set, dayStart: ('dayStart' in p.set ? p.set.dayStart : cur.dayStart) ?? undefined } as Settings;
	const block = checkSettings(next).find((i) => i.severity === 'block');
	if (block) return { error: block.reason };
	const clean = cleanSettings(next);
	// A unit's rename counts when the new name is a unit now, and the old one isn't.
	const isUnit = (n: string) => clean.units!.some((k) => k.units.some((x) => unitWord(x.name) === unitWord(n)));
	const moves = Object.entries(p.unitRenames).filter(([from, to]) => from !== to && isUnit(to) && (unitWord(from) === unitWord(to) || !isUnit(from)));
	// Fields that use the new name as a word of its own would become this unit, and its Undo would take them along.
	const before = unitTable(cur.units!);
	const taken = moves.find(([from, to]) => !before.same(from, to) && fieldsIn(accountId, to).length);
	if (taken) return { error: `“${taken[1]}” is already on ${fieldsIn(accountId, taken[1]).length === 1 ? 'a field' : 'fields'} as a word of its own. Pick another name.` };
	// What it clears with it belongs to this change too.
	const changed = (Object.keys(settingsFields.shape) as (keyof SettingsSet)[]).filter((k) => ordered(cur[k]) !== ordered(clean[k]));
	const pick = (s: Settings) => Object.fromEntries(changed.map((k) => [k, s[k] ?? null])) as SettingsSet;
	// Members in no grouping are in the first: before another takes its place, they are put in it by name, so they stay.
	const first = cur.groupings?.[0]?.id ?? '';
	const keep = changed.includes('groupings') && !!first && clean.groupings?.[0]?.id !== first && !!clean.groupings?.some((g) => g.id === first);
	// Types of an account from before there were packs are stored with the packs they came from.
	if (changed.length)
		db.transaction(() => {
			if (keep) keepInFirst(accountId, first);
			saveSettings(accountId, { ...Object.fromEntries(changed.map((k) => [k, clean[k]])), ...(changed.includes('taskTypes') ? { packs: getPacks(accountId) } : {}) } as Partial<Settings>);
		});
	// A rename counts when the old name is gone and the new one is there.
	const has = (n: string) => clean.ranges.some((r) => r.name === n);
	const renames = new Map(Object.entries(p.renames).filter(([from, to]) => from !== to && has(to) && !has(from)));
	renameRanges(accountId, renames);
	renameUnits(accountId, moves);
	return { was: pick(cur), now: pick(clean), renames: Object.fromEntries(renames), unitRenames: Object.fromEntries(moves) };
}
