import { LINES_FOR, type Kind } from '#lib/detail/sections.ts';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { db } from './db';
import { habit, settings, tag } from './db/schema';
import type { DayRange } from '#lib/engine/day.ts';
import type { LogGuide } from '#lib/log/guide.ts';
import type { PastDays } from '#lib/engine/backfill.ts';
import { PACKS, PACKS_BEFORE } from '#lib/packs.ts';
import { MAX_PINS, quickLogs } from '#lib/settings/lines.ts';
import { PLAIN_TASK_TYPES, type TaskType } from '#lib/task-types.ts';
import { DEFAULT_WEIGHTS, groupTable, readGroupings, starterGroupings, type Grouping, type GroupTable, type Weights } from '#lib/groupings.ts';
import { readKinds, STARTER_KINDS, TIME, unitTable, type UnitKind, type UnitTable } from '#lib/units.ts';
import { readStats } from '#lib/stats/model.ts';
import { readViews, type ViewSettings } from '#lib/views.ts';
import type { Scheme } from '#lib/themes/model.ts';
import { wellFormed, type CustomTheme } from '#lib/themes/custom.ts';

export interface Settings {
	/** Before units were stored: the weight unit. Now only says what Weight is shown in until they are. */
	weightUnit: string;
	/** Kinds of units and the units in them. Unset reads as the starting ones (src/lib/units.ts). */
	units?: UnitKind[];
	/** Groupings of tags. Unset reads as the one there was before they were stored (src/lib/groupings.ts). */
	groupings?: Grouping[];
	/** IANA zone from the browser, e.g. Europe/Berlin; used for reminders. */
	timeZone?: string;
	/** HH:MM when a new day begins. Unset until the user has been asked. */
	dayStart?: string;
	/** Named parts of the day that cues can point to. */
	ranges: DayRange[];
	/** New habits open in the guided setup instead of the full editor. */
	guidedSetup: boolean;
	/** Read only for accounts from before `newLines`: every line on every new habit. */
	showAllSections: boolean;
	/** Lines every new habit of a kind shows from the start (src/lib/detail/sections.ts). */
	newLines?: Partial<Record<Kind, string[]>>;
	/** Before views: Today, Habits and the Library group by Area. Now only seeds the Standard view. */
	groupByArea: boolean;
	/** Filters, sorts, layout and the view template. Unset until first saved (reads as Standard). */
	views?: ViewSettings;
	/** Habits offered as home screen shortcuts, in order. */
	pinned: string[];
	/** Habits to break whose shortcut counts a resisted craving; the others' log a slip. By id. */
	iconTaps?: Record<string, 'resisted'>;
	/** While private habits are hidden, Today and the routines they are in show no sign of them (withhold.ts). */
	privateQuiet?: boolean;
	/** How many minutes of focus a day is to have, over every habit and focus time (the timer says how far it is). Unset: no goal. */
	focusGoal?: number | null;
	/** Task types: the ones the packs brought and the ones you saved. */
	taskTypes: TaskType[];
	/** Hints that were there once and are done with (src/lib/hints.ts). */
	hints?: string[];
	/** The order of the sections on a habit's page, per kind (src/lib/detail/sections.ts). */
	detail?: Record<string, string[]>;
	/** Habits whose log shows every place open, by id. Without one, one is open. */
	logLayouts?: Record<string, 'all'>;
	/** Habits whose log can lead through itself, one set at a time (src/lib/log/guide.ts), by id. Without one it is the list alone. */
	logGuides?: Record<string, LogGuide>;
	/** Starter packs copied in. Unset on an account from before there were packs: it has what used to be built in. */
	packs?: string[];
	/** The starting Areas were created once; deleting them all doesn't bring them back. */
	areasSeeded?: boolean;
	/** Stats boards, cards and custom measures (src/lib/stats/model.ts). Unset until Stats is first opened. */
	stats?: unknown;
	/** How far back past days can be logged: null any time, 0 off, N days back. */
	pastDays: PastDays;
	/** Today says when yesterday has habits left unlogged, with a link to log them. */
	nudgeYesterday: boolean;
	/** A free Markdown note per day on Today and the Day page. Off unless chosen. Part of the Journal feature. */
	dayNote: boolean;
	/** The theme the app is painted in, by id: a preset's or one of yours (src/lib/themes). Unset is Stone. */
	theme?: string | null;
	/** Light or dark: as the device is, or always one. Unset is as the device. */
	scheme?: Scheme | null;
	/** Themes of your own, in the order they were made. */
	themes?: CustomTheme[] | null;
}

const defaults: Settings = {
	weightUnit: 'kg',
	ranges: [],
	guidedSetup: true,
	showAllSections: false,
	groupByArea: false,
	pinned: [],
	taskTypes: [],
	pastDays: null,
	nudgeYesterday: true,
	dayNote: false
};

/** What an account starts with: nothing that belongs to one kind of tracking. */
export const newAccountSettings = () => ({ packs: [], units: STARTER_KINDS.filter((k) => k.id === TIME), groupings: starterGroupings(), stats: { seeded: true }, views: newViews() });
/** Nothing about identities is said when you log, unless you turn it on. */
function newViews(): ViewSettings {
	const v = readViews(undefined);
	return { ...v, today: { ...v.today, lines: v.today.lines.filter((l) => l !== 'identities') }, own: {} };
}

/** Lines every new habit shows. Before it was per line there was one switch for all of them. */
export const getNewLines = (s: Settings): Partial<Record<Kind, string[]>> => s.newLines ?? (s.showAllSections ? structuredClone(LINES_FOR) as unknown as Record<Kind, string[]> : {});

export const getSettings = (accountId: string): Settings => settingsOf(db.select().from(settings).where(eq(settings.accountId, accountId)).get()?.data);

/** What is stored, as settings. */
function settingsOf(data: unknown): Settings {
	const s: Settings = { ...defaults, ...((data as Partial<Settings>) ?? {}) };
	// Themes of your own that every part can read: one in another shape (an export written by hand) is left out.
	if (s.themes != null) s.themes = Array.isArray(s.themes) ? s.themes.filter(wellFormed) : [];
	return s;
}

/** What is stored, with all the app fills in where nothing is: views and Stats too, which are read on their own. */
export function wholeSettings(data: unknown): Settings {
	const s = settingsOf(data);
	return { ...s, views: readViews(s.views, { groupByArea: s.groupByArea }), stats: readStats(s.stats) };
}

export function saveSettings(accountId: string, next: Partial<Settings>) {
	const data = { ...getSettings(accountId), ...next };
	db.insert(settings)
		.values({ accountId, data: data as unknown as Record<string, unknown> })
		.onConflictDoUpdate({ target: settings.accountId, set: { data: data as unknown as Record<string, unknown> } })
		.run();
}

/** The account's units, with the starting ones until it changes them. */
export function getKinds(accountId: string): UnitKind[] {
	const s = getSettings(accountId);
	return readKinds(s.units, s.weightUnit);
}
export const getUnits = (accountId: string): UnitTable => unitTable(getKinds(accountId));

/** The packs an account has. */
export const getPacks = (accountId: string): string[] => getSettings(accountId).packs ?? PACKS_BEFORE;

/** What a new Task can start from: your types, then the plain ones. */
export function getTaskTypes(accountId: string): TaskType[] {
	const s = getSettings(accountId);
	const before = s.packs ? [] : PACKS.filter((p) => PACKS_BEFORE.includes(p.id)).flatMap((p) => p.types).filter((t) => !s.taskTypes.some((x) => x.key === t.key));
	const own = [...before, ...s.taskTypes];
	return [...own, ...PLAIN_TASK_TYPES.filter((t) => !own.some((x) => x.key === t.key))];
}

/** The account's groupings; before it changes them, its tags with the weights it had set in Stats. */
export function getGroupings(accountId: string): Grouping[] {
	const s = getSettings(accountId);
	const w = (s.stats as { muscle?: Partial<Weights> } | undefined)?.muscle;
	return readGroupings(s.groupings, { ...DEFAULT_WEIGHTS, ...w });
}
/** The grouping each tag was put in, by its lower-case name. */
export const tagGroups = (accountId: string): Record<string, string> =>
	Object.fromEntries(
		db
			.select({ name: tag.name, grouping: tag.grouping })
			.from(tag)
			.where(and(eq(tag.accountId, accountId), isNotNull(tag.grouping)))
			.all()
			.map((t) => [t.name.toLowerCase(), t.grouping!])
	);
export const getGroups = (accountId: string): GroupTable => groupTable(getGroupings(accountId), tagGroups(accountId));

/**
 * Members put in no grouping, or in one that is gone, are in the first. Before another grouping becomes first, they are
 * put in `first` by name, so they stay where they are. How many were; null when `first` isn't first any more.
 */
export function keepInFirst(accountId: string, first: string): number | null {
	const ids = getGroupings(accountId).map((g) => g.id);
	if (ids[0] !== first) return null;
	const stray = db
		.select({ id: tag.id, grouping: tag.grouping })
		.from(tag)
		.where(eq(tag.accountId, accountId))
		.all()
		.filter((t) => !t.grouping || !ids.includes(t.grouping))
		.map((t) => t.id);
	if (stray.length) db.update(tag).set({ grouping: first }).where(and(eq(tag.accountId, accountId), inArray(tag.id, stray))).run();
	return stray.length;
}

/** The user's views, with defaults filled in. */
export function getViews(accountId: string): ViewSettings {
	const s = getSettings(accountId);
	return readViews(s.views, { groupByArea: s.groupByArea });
}

export function saveViews(accountId: string, views: ViewSettings) {
	saveSettings(accountId, { views });
}

/** Pinned habits that are archived or deleted: they wait off the app icon's menu and hold no place in it, and come back to it with the habit. */
function waitingOf(accountId: string, ids: string[]): Set<string> {
	if (!ids.length) return new Set();
	const rows = db
		.select({ id: habit.id, archived: habit.archived, deleteAfter: habit.deleteAfter })
		.from(habit)
		.where(and(eq(habit.accountId, accountId), inArray(habit.id, ids)))
		.all();
	return new Set(rows.filter((h) => h.archived || h.deleteAfter !== null).map((h) => h.id));
}

/** The pinned habits that wait off the menu, in its order, for Settings to name with Take out. */
export function waitingPins(accountId: string): { id: string; name: string; deleted: boolean }[] {
	const pinned = getSettings(accountId).pinned;
	if (!pinned.length) return [];
	const rows = db
		.select({ id: habit.id, name: habit.name, archived: habit.archived, deleteAfter: habit.deleteAfter })
		.from(habit)
		.where(and(eq(habit.accountId, accountId), inArray(habit.id, pinned)))
		.all();
	return pinned.flatMap((id) => rows.filter((h) => h.id === id && (h.archived || h.deleteAfter !== null)).map((h) => ({ id: h.id, name: h.name, deleted: h.deleteAfter !== null })));
}

/** The account's own habits that are there, not archived or deleted: those that hold a place in the menu. */
function liveOf(accountId: string, ids: string[]): Set<string> {
	if (!ids.length) return new Set();
	const rows = db
		.select({ id: habit.id })
		.from(habit)
		.where(and(eq(habit.accountId, accountId), inArray(habit.id, ids), eq(habit.archived, false), isNull(habit.deleteAfter)))
		.all();
	return new Set(rows.map((h) => h.id));
}

/**
 * The app icon's menu as it is: the first four pinned habits that are there, those past the four (back from the archive
 * with the menu full) until there is room, and the archived or deleted ones, which wait for their habit.
 */
export function pinsNow(accountId: string): { menu: string[]; over: string[]; waiting: { id: string; deleted: boolean }[] } {
	const pinned = getSettings(accountId).pinned;
	const rows = pinned.length
		? db
				.select({ id: habit.id, archived: habit.archived, deleteAfter: habit.deleteAfter })
				.from(habit)
				.where(and(eq(habit.accountId, accountId), inArray(habit.id, pinned)))
				.all()
		: [];
	const of = (id: string) => rows.find((h) => h.id === id);
	const shown = pinned.filter((id) => of(id) && !of(id)!.archived && of(id)!.deleteAfter === null);
	const waiting = pinned.flatMap((id) => {
		const h = of(id);
		return h && (h.archived || h.deleteAfter !== null) ? [{ id, deleted: h.deleteAfter !== null }] : [];
	});
	return { menu: shown.slice(0, MAX_PINS), over: shown.slice(MAX_PINS), waiting };
}

/** What a tap on a habit to break logs in the app icon's menu. Kept while it is out of the menu, too. */
export type IconTap = 'slip' | 'resisted';
export const iconTap = (s: Pick<Settings, 'iconTaps'>, habitId: string): IconTap => s.iconTaps?.[habitId] ?? 'slip';
export function setIconTap(accountId: string, habitId: string, tap: IconTap) {
	const { [habitId]: _, ...rest } = getSettings(accountId).iconTaps ?? {};
	saveSettings(accountId, { iconTaps: tap === 'slip' ? rest : { ...rest, [habitId]: tap } });
}

/** Whether the account's habit can be pinned anew from the app: one its quick link logs (`quickLogs`), so not a group. */
export function pinnable(accountId: string, habitId: string): boolean {
	const h = db.select({ direction: habit.direction, schedule: habit.schedule }).from(habit).where(and(eq(habit.accountId, accountId), eq(habit.id, habitId))).get();
	return !!h && quickLogs({ direction: h.direction, schedule: h.schedule as { kind: string } | null });
}

/**
 * Offer a habit as a home screen shortcut, or stop. The menu holds four: the oldest in it goes, and is named, so whoever
 * pinned can say so; `was` is the list before, for an Undo (setPins with `restore`). One in the menu already stays where
 * it is. Archived and deleted habits wait after the rest and hold no place, so they never push one out, nor do they when
 * they come back; one past the four stays there until there is room. A habit gone for good leaves the list.
 */
export function setPinned(accountId: string, habitId: string, pinned: boolean): { was: string[]; dropped: string | null } {
	const was = getSettings(accountId).pinned;
	const live = liveOf(accountId, [...was, habitId]);
	const waits = waitingOf(accountId, [...was, habitId]);
	const shown = was.filter((x) => live.has(x));
	const waiting = was.filter((x) => waits.has(x) && x !== habitId);
	let next: string[];
	let dropped: string | null = null;
	if (!pinned) next = [...shown.filter((x) => x !== habitId), ...waiting];
	else if (!live.has(habitId)) next = [...shown, ...waiting, ...(waits.has(habitId) ? [habitId] : [])];
	else if (shown.slice(0, MAX_PINS).includes(habitId)) next = [...shown, ...waiting];
	else {
		const others = shown.filter((x) => x !== habitId);
		const inMenu = others.slice(0, MAX_PINS);
		const keep = inMenu.slice(-(MAX_PINS - 1));
		dropped = inMenu.find((x) => !keep.includes(x)) ?? null;
		next = [...keep, habitId, ...others.slice(MAX_PINS), ...waiting];
	}
	saveSettings(accountId, { pinned: next });
	return { was, dropped };
}

/**
 * The app icon's menu exactly as given, in this order: the account's own habits that aren't archived, four at most.
 * One is pinned anew only when its quick link logs it (`quickLogs`: a habit to break logs a slip); one pinned already
 * stays whatever it is, as a habit's page or the assistant may have pinned it. A pinned habit that is archived or
 * deleted may stay, waiting after the rest without a place, and so may one past the four that was pinned already (one
 * back from the archive with the menu full), until there is room. An Undo (`restore`) puts back the list it was: every
 * habit in it that is still there comes back, and those it held wait again, or stay past the four.
 */
export function setPins(accountId: string, ids: string[], restore = false): { was: string[]; now: string[] } {
	const was = getSettings(accountId).pinned;
	const given = [...new Set(ids)];
	const rows = given.length
		? db
				.select({ id: habit.id, direction: habit.direction, schedule: habit.schedule })
				.from(habit)
				.where(and(eq(habit.accountId, accountId), inArray(habit.id, given), eq(habit.archived, false), isNull(habit.deleteAfter)))
				.all()
		: [];
	// Only one that was pinned already can wait or stay past the four: an archived habit is never pinned anew.
	const before = restore ? given : was;
	const own = new Set(rows.filter((h) => before.includes(h.id) || quickLogs({ direction: h.direction, schedule: h.schedule as { kind: string } | null })).map((h) => h.id));
	const waiting = waitingOf(accountId, given.filter((id) => before.includes(id)));
	let places = MAX_PINS;
	const now = [...given.filter((id) => own.has(id) && (places-- > 0 || before.includes(id))), ...given.filter((id) => waiting.has(id))];
	saveSettings(accountId, { pinned: now });
	return { was, now };
}
