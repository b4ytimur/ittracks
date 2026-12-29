// What a page of the app gets while private habits are locked (src/lib/server/private-lock.ts): none of their names,
// notes or figures. Every load, form action and endpoint the app's pages read goes through here (a guard test holds every
// route to it), so a page built later is covered too:
//
// - A habit's own pages (its page, Stats, chain, share, log, quick log) and a Task only they use go to /private, which
//   asks for the passcode and comes back.
// - Anything else about one of them is left out of what is sent: an object that names it (habitId, taskId, habit, id),
//   an id of it in a list, an entry keyed by its id. So is what only they have: Areas, identities, tags (a list of tag
//   names goes through `seenTags`) and Collections. Today keeps a row for each, in whichever list it stands
//   (lockedRow, lockedBreakRow), with the scramble in place of its name, its time, and its one-press log.
// - Any name still left in a sentence (a note, a band message, an insight) becomes its scramble. The app's own words (a
//   Gallery template) and what was just typed (a search) stay as they are, or the scramble would tell what it stands for.
//
// With nothing locked, all of this does nothing at all.
import { error, isActionFailure, json, redirect, type RequestEvent, type ServerLoadEvent } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from './db';
import { habit, identity, task } from './db/schema';
import { measureUnseen, unseenBy } from './core/private';
import { appActor } from './core/actor';
import { asOn } from './rehearse';
import { scrambleOf } from '#lib/private/scramble.ts';
import type { BreakItem, TodayItem, loadToday } from './today';

/** What is kept from one page: the locked habits and the Tasks, Areas and identities only they have, by id, and the names' scrambles. */
export interface Plan {
	/** The locked habits, and the Tasks only they use. */
	ids: ReadonlySet<string>;
	/** The Areas, identities, tags and Collections only they have: their rows go, while what is kept to one keeps its id, which says nothing (views: shown-views.ts). */
	rows: ReadonlySet<string>;
	/** The names of those tags, in lower case. */
	tags: ReadonlySet<string>;
	/** Field names only those Tasks have: a measure whose formula names one goes too. */
	fields: ReadonlySet<string>;
	/** Locked rows a page keeps on purpose (Today's), marked `locked: true`. */
	keep: ReadonlySet<string>;
	names: [RegExp, string, string][];
}

/** What a sentence says in place of a locked name when no sign of it is to be seen. */
const SOMETHING = 'something';

const PLANS = new WeakMap<object, Plan | null>();

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The plan for this request, worked out once; null when nothing is locked. */
export function planOf(locals: App.Locals): Plan | null {
	const privacy = locals.privacy;
	if (!privacy?.locked.size || !locals.account) return null;
	if (PLANS.has(privacy)) return PLANS.get(privacy)!;
	const accountId = locals.account.id;
	const habits = [...privacy.locked];
	const unseen = unseenBy({ ...appActor(accountId), hidden: privacy.locked });
	const tasks = [...unseen.tasks];
	const identities = [...unseen.identities];
	const named = [
		...db.select({ id: habit.id, name: habit.name }).from(habit).where(and(eq(habit.accountId, accountId), inArray(habit.id, habits))).all(),
		...(tasks.length ? db.select({ id: task.id, name: task.name }).from(task).where(and(eq(task.accountId, accountId), inArray(task.id, tasks))).all() : []),
		...(identities.length ? db.select({ id: identity.id, name: identity.statement }).from(identity).where(and(eq(identity.accountId, accountId), inArray(identity.id, identities))).all() : [])
	];
	const names = named
		.filter((n) => n.name.trim().length > 0)
		.sort((a, b) => b.name.length - a.name.length)
		// A short name is matched as written, so "Read" doesn't take every "read" in a sentence; a longer one in any case.
		.map((n): [RegExp, string, string] => {
			const name = n.name.trim();
			return [new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, name.length > 4 ? 'giu' : 'gu'), name, privacy.quiet ? SOMETHING : scrambleOf(n.id)];
		});
	const plan: Plan = {
		ids: new Set([...habits, ...tasks]),
		rows: new Set([...unseen.areas, ...identities, ...[...unseen.tags.values()].flat(), ...unseen.collections]),
		tags: new Set(unseen.tags.keys()),
		fields: unseen.fields,
		keep: new Set(),
		names
	};
	PLANS.set(privacy, plan);
	return plan;
}

/** A sentence with every locked name in it as its scramble. */
export function scrub(plan: Plan, text: string): string {
	if (!text) return text;
	let out = text;
	for (const [re, , scramble] of plan.names) out = out.replace(re, scramble);
	return out;
}

/** Whether a text or a file names a locked habit or Task, as a template kept from one does. */
export const names = (plan: Plan | null, what: unknown) => {
	if (!plan) return false;
	const text = JSON.stringify(what);
	// The patterns are global ones (scrub replaces every match), so each starts from the beginning.
	return plan.names.some(([re]) => text.search(re) >= 0);
};

/** For a template file: private habits inside the one shared, and the Tasks only they use, stay out while they are hidden. */
export const seenOf = (locals: App.Locals) => {
	const seen = (id: string) => !planOf(locals)?.ids.has(id);
	return { seen, seenTask: seen };
};

/** Names already taken, in lower case, for a page that says when a template brings one again: a locked one isn't said to be there. */
export const seenNames = (locals: App.Locals, rows: { id: string; name: string }[]) => seenRows(locals, rows).map((r) => r.name.trim().toLowerCase());

/** Tag names for a page: without those only hidden Tasks have, whose names would give them away. */
export const seenTags = (locals: App.Locals, tags: string[]) => {
	const plan = planOf(locals);
	return plan ? tags.filter((t) => !plan.tags.has(t.trim().toLowerCase())) : tags;
};

/** Rows a load works with by their id, without the ones left out of its answer. */
export const seenRows = <T extends { id: string }>(locals: App.Locals, rows: T[]) => {
	const plan = planOf(locals);
	return plan ? rows.filter((r) => !plan.ids.has(r.id) && !plan.rows.has(r.id)) : rows;
};

/** Whether a Collection is kept back as things stand now: a change made since the request began can leave only locked Tasks in it. */
export const lockedNow = (locals: App.Locals, collectionId: string) =>
	!!locals.privacy?.locked.size && unseenBy({ ...appActor(locals.account!.id), hidden: locals.privacy.locked }).collections.has(collectionId);

/** A list of ids a page sent back whole, with the locked ones it never got put back in. */
export function keepWithheld(locals: App.Locals, was: readonly string[], sent: string[]): string[] {
	const plan = planOf(locals);
	return plan ? putBackIn(was, sent, (id) => plan.ids.has(id)) : sent;
}

/** A list of ids with those it lacks and `lost` says put back in: each after what stood before it. */
export function putBackIn(was: readonly string[], sent: readonly string[], lost: (id: string) => boolean): string[] {
	const out = [...sent];
	was.forEach((id, i) => {
		if (!lost(id) || out.includes(id)) return;
		const before = was.slice(0, i).findLast((x) => out.includes(x));
		out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, id);
	});
	return out;
}

/** Settings of a habit that point at another one (its Instead): they stay, with the id alone. */
const POINTERS: ReadonlySet<string> = new Set(['ifThen']);

const isPlain = (v: unknown): v is Record<string, unknown> => {
	if (!v || typeof v !== 'object') return false;
	const p = Object.getPrototypeOf(v);
	return p === Object.prototype || p === null;
};

/** Whether this object is about something locked: it names a locked habit or Task as itself or as what it belongs to. */
function about(plan: Plan, o: Record<string, unknown>) {
	for (const k of ['habitId', 'taskId', 'habit', 'task', 'id'] as const) {
		const v = o[k];
		if (typeof v === 'string' && (plan.ids.has(v) || (k === 'id' && plan.rows.has(v)))) return v;
	}
	return typeof o.formula === 'string' && measureUnseen(plan, { formula: o.formula }) ? 'measure' : null;
}

/** Whether a page may keep this: a locked row it asked for (Today), marked as one. */
const kept = (plan: Plan, o: Record<string, unknown>, id: string) => plan.keep.has(id) && o.locked === true;

/** The data with everything about a locked habit left out and every locked name scrambled. */
export function withhold<T>(plan: Plan | null, data: T): T {
	if (!plan) return data;
	// Inside a kept row, the ids of the locked habits it holds (a routine's) stay, so the page can draw it.
	const walk = (v: unknown, inKept = false): unknown => {
		if (typeof v === 'string') return scrub(plan, v);
		if (Array.isArray(v)) {
			const out: unknown[] = [];
			for (const x of v) {
				if (typeof x === 'string' && plan.ids.has(x) && !(inKept && plan.keep.has(x))) continue;
				if (isPlain(x)) {
					const id = about(plan, x);
					if (id && !kept(plan, x, id)) continue;
					out.push(walk(x, inKept || id !== null));
					continue;
				}
				out.push(walk(x, inKept));
			}
			return out;
		}
		if (v instanceof Map) {
			const out = new Map();
			for (const [k, x] of v) {
				if (typeof k === 'string' && plan.ids.has(k)) continue;
				if (isPlain(x)) {
					const id = about(plan, x);
					if (id && !kept(plan, x, id)) continue;
				}
				out.set(typeof k === 'string' ? scrub(plan, k) : k, walk(x));
			}
			return out;
		}
		if (v instanceof Set) return new Set([...v].filter((x) => !(typeof x === 'string' && plan.ids.has(x))).map((x) => walk(x)));
		if (isPlain(v)) {
			const out: Record<string, unknown> = {};
			for (const [k, x] of Object.entries(v)) {
				if (plan.ids.has(k)) continue;
				if (isPlain(x)) {
					const id = POINTERS.has(k) ? null : about(plan, x);
					if (id && !kept(plan, x, id)) continue;
					out[k] = walk(x, inKept || id !== null);
					continue;
				}
				out[k] = walk(x, inKept);
			}
			return out;
		}
		return v;
	};
	return walk(data) as T;
}

/** Where a locked page sends the browser: the passcode, then back here. */
export const privatePath = (url: URL) => `/private?to=${encodeURIComponent(url.pathname + url.search)}`;

/** A page about a locked habit, a Task or a Collection only they have: go and ask for the passcode. Nothing of the page is worked out first. */
export function gate(locals: App.Locals, id: string | null | undefined, url: URL) {
	const plan = planOf(locals);
	if (plan && id && (plan.ids.has(id) || plan.rows.has(id))) redirect(303, privatePath(url));
}

/** An endpoint about a locked habit: refused, with what to do. */
export function gateApi(locals: App.Locals, id: string | null | undefined) {
	const plan = planOf(locals);
	if (plan && id && plan.ids.has(id)) error(403, 'This habit is private: show your private habits first.');
}

/**
 * A habit asked for by a name someone typed, while private habits are locked: whether one of them has it isn't said, so a
 * name that finds none is taken as a locked one too. `seen`: the habit it found.
 */
export const maybeLocked = (locals: App.Locals, seen: string | undefined): boolean => {
	const plan = planOf(locals);
	return !!plan?.ids.size && (seen === undefined || plan.ids.has(seen));
};

type Event = Pick<RequestEvent, 'locals' | 'params' | 'url'>;
// What a wrapped load or action is given when nothing says more. A route's own file says more (its PageServerLoad or
// Actions); the copy SvelteKit makes of it to work out PageData drops that, and these keep its params as strings there.
type LoadEvent = ServerLoadEvent<Record<string, string>, Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
type ActionEvent = RequestEvent<Record<string, string>>;

/** The route's own ids (a habit's, a Task's): a page named by a locked one asks for the passcode before it loads. */
function gateParams(e: Event) {
	for (const v of Object.values(e.params ?? {})) if (typeof v === 'string') gate(e.locals, v, e.url);
}

/** A load whose answer is withheld while private habits are locked, and whose page asks for the passcode if it is about one. */
export function lockable<E extends Event = LoadEvent, R = unknown>(
	load: (e: E) => R,
	opts: {
		keep?: (e: E) => ReadonlySet<string>;
		/** The answer's parts with no words of the account's own in them (a ready-made template, the words just searched for): their text stays as it is. */
		asIs?: (data: Awaited<R>) => string[];
	} = {}
): (e: E) => R {
	return ((e: E) => {
		gateParams(e);
		const done = (data: unknown) => {
			const plan = planOf(e.locals);
			if (!plan) return data;
			const mine = opts.keep ? { ...plan, keep: opts.keep(e) } : plan;
			const asIs = opts.asIs && isPlain(data) ? opts.asIs(data as Awaited<R>) : [];
			const out = withhold(mine, data);
			for (const k of asIs) (out as Record<string, unknown>)[k] = withhold({ ...mine, names: [] }, (data as Record<string, unknown>)[k]);
			return out;
		};
		// A page drawn for a day to come, for a device to keep (rehearse.ts): each part of it is read as on that day.
		const ahead = e.locals.ahead;
		const r = ahead ? asOn(e.locals.account!.id, ahead.today, ahead.date, () => load(e)) : load(e);
		return r instanceof Promise ? r.then(done) : done(r);
	}) as (e: E) => R;
}

/** Form actions whose answers are withheld the same way. A failure's data is too; a redirect or a thrown error goes on. */
export function lockActions<A extends Record<string, (e: ActionEvent) => unknown>>(actions: A): A {
	const out: Record<string, (e: Event) => unknown> = {};
	for (const [name, act] of Object.entries(actions))
		out[name] = async (e: Event) => {
			gateParams(e);
			const r = await (act as (e: Event) => unknown)(e);
			const plan = planOf(e.locals);
			if (!plan || r === undefined || r === null) return r;
			if (isActionFailure(r)) {
				(r as { data: unknown }).data = withhold(plan, r.data);
				return r;
			}
			return withhold(plan, r);
		};
	return out as unknown as A;
}

/** json() for an endpoint the app's pages read: withheld the same way. */
export function lockedJson(locals: App.Locals, data: unknown, init?: ResponseInit) {
	return json(withhold(planOf(locals), data), init);
}

/** Where private habits are shown from, in words. */
export const showWay = (locals: App.Locals) => (locals.privacy?.quiet ? 'in Settings, under Account › Private habits' : 'Show private habits, in any page’s ⋯');

/** A download the app offers (an export, the journal): while private habits are locked it holds them too, so it waits. */
export function gateDownload(locals: App.Locals) {
	if (planOf(locals)) error(403, `This download holds your private habits: show them first (${showWay(locals)}), then download it again.`);
}


/**
 * Today's row for a locked habit to break: kept so a craving resisted can be counted with one press, with its scramble for
 * a name and nothing else (no days, slips, limit, cost, plan, feelings, places or identities). `limited`: a limit's ⋯ says
 * Log one…, a slip's Log a slip….
 */
export function lockedBreakRow(item: BreakItem): BreakItem & { locked: true; limited: boolean } {
	return {
		...item,
		locked: true,
		limited: !!item.limit,
		name: scrambleOf(item.habitId),
		days: 0,
		longest: 0,
		slippedToday: 0,
		ifThen: null,
		slipMeans: null,
		triggers: [],
		places: [],
		with: [],
		top: [],
		resistedThisWeek: 0,
		identities: [],
		reframe: null,
		cost: null,
		limit: null
	};
}

/**
 * Today's row for a locked habit: kept so it can be logged with one press, with its scramble for a name, its time
 * (or times, and which are logged: its button is about one of them), its button (Done or Log) and nothing else (no plan, streak, progress, note, Variant, level or identity). The page marks it Private (`locked`).
 */
export function lockedRow(item: TodayItem): TodayItem & { locked: true } {
	const o = item.occurrence;
	return {
		...item,
		locked: true,
		name: scrambleOf(item.habitId),
		nextDue: null,
		nextVariant: null,
		ended: null,
		occurrence: o && { ...o, variantName: null, level: null },
		streak: '',
		atRisk: false,
		earlyVariant: null,
		multiVariant: false,
		cue: { time: item.cue.time, place: null, after: null, range: null },
		early: item.early?.part ? null : item.early,
		afterHabitId: null,
		upNext: false,
		levels: null,
		identities: [],
		reframe: null,
		bundle: null,
		reward: null,
		progression: null,
		startedEarly: false,
		perWeek: null,
		canRepeat: false,
		pausedUntil: null,
		stats: { consistency: null, days: 0, week: 0, total: 0, lastDone: null },
		last: null,
		progress: null,
		timed: null
	};
}

/** Hidden habits of which no sign is to be seen, so what a page counts leaves them out; undefined when there are none. */
export const unseenHabits = (locals: App.Locals): ReadonlySet<string> | undefined => (locals.privacy?.quiet ? locals.privacy.locked : undefined);

/** The locked rows Today keeps: none of them where no sign of them is to be seen. */
export const keptRows = (locals: App.Locals): ReadonlySet<string> => (unseenHabits(locals) ? new Set() : (locals.privacy?.locked ?? new Set()));

/** Today without the locked habits at all. A routine or group they are in counts only the others. */
function seenToday(loaded: ReturnType<typeof loadToday>, locked: ReadonlySet<string>): ReturnType<typeof loadToday> {
	const seen = <T extends { habitId: string }>(rows: T[]) => rows.filter((b) => !locked.has(b.habitId));
	const build = seen(loaded.build).map((b) => {
		if (!b.group?.kids.some((id) => locked.has(id))) return b;
		const kids = b.group.kids.filter((id) => !locked.has(id));
		// Only locked ones are in it that day: its number would count them.
		const none = !loaded.build.some((k) => kids.includes(k.habitId) && k.occurrence);
		return { ...b, group: { ...b.group, kids, ...(none ? { done: 0, total: 0 } : {}) } };
	});
	return { ...loaded, build, tracking: seen(loaded.tracking), resting: seen(loaded.resting), paused: seen(loaded.paused), breaking: seen(loaded.breaking), later: seen(loaded.later) };
}

/**
 * Today with each locked private habit as a row of its own, in the list it stands in (lockedRow and lockedBreakRow,
 * above): due, to break, tracked, not due, paused or started later. A row logged without a log to fill in keeps
 * that (`plain`), so its button says Done as it would shown; a paused one keeps until when.
 */
export function lockToday(locals: App.Locals, loaded: ReturnType<typeof loadToday>, plain: ReadonlySet<string>) {
	if (!planOf(locals)) return loaded;
	const locked = locals.privacy!.locked;
	if (locals.privacy!.quiet) return seenToday(loaded, locked);
	const row = <T extends TodayItem>(b: T) => (locked.has(b.habitId) ? { ...lockedRow(b), plain: plain.has(b.habitId), pausedUntil: b.pausedUntil } : b);
	return {
		...loaded,
		build: loaded.build.map((b) => (locked.has(b.habitId) ? lockedRow(b) : b)),
		tracking: loaded.tracking.map(row),
		resting: loaded.resting.map(row),
		paused: loaded.paused.map(row),
		breaking: loaded.breaking.map((b) => (locked.has(b.habitId) ? lockedBreakRow(b) : b)),
		later: loaded.later.map((l) => (locked.has(l.habitId) ? { ...l, name: scrambleOf(l.habitId), locked: true as const } : l))
	};
}
