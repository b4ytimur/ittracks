// Everything an account logged, in the shape the stats engine reads, plus the stored boards.
// One read per table: the engine does the rest in memory, so a card never needs its own query.
import { and, asc, eq, inArray, isNull, lte, ne } from 'drizzle-orm';
import { db } from './db';
import { whileUnchanged } from './db/unchanged';
import { area, craving, entry, habit, habitIdentity, identity, metric, occurrence, slip, slot, tag, task, taskPart, taskTag, variant } from './db/schema';
import { getGroups, getSettings, getUnits, getViews, saveSettings } from './settings';
import { scheduleAt, settleAll, timeIn, userToday } from './today';
import { listAreas } from './repo/areas';
import { listIdentities } from './repo/identities';
import { computeCard, describeLog, prepare, singleRows, type CardResult, type Ctx, type Dataset, type DsPart, type Prepared } from '#lib/stats/engine.ts';
import { readStats, statsSettings, type Board, type StatCard, type StatsSettings } from '#lib/stats/model.ts';
import { startingBoards } from '#lib/stats/auto.ts';
import { withSeeds, type SeedField } from '#lib/stats/seed.ts';
import { autoTitle, statCtx, type Catalog } from '#lib/stats/catalog.ts';
import { catalogOf } from '#lib/stats/catalog-of.ts';
import { checkCard } from '#lib/rules/stats.ts';
import { DEFAULT_STREAK_RULE } from '#lib/engine/streak.ts';
import { inReadingOrder } from '#lib/rowtext.ts';
import { setsIn } from '#lib/set-kind.ts';
import { todayIn } from '#lib/engine/day.ts';
import { appActor } from './core/actor';
import { uuidv5 } from './ids';
import { carriesOver } from './worked-out';
import { boardsSeen, cardSeen, limitDataset } from './core/limit';
import { measureUnseen, unseenBy } from './core/private';
import { value as formatValue } from '#lib/stats/format.ts';
import { isGroup, type Schedule } from '#lib/engine/schedule.ts';
import { placedByPeriod } from '#lib/engine/unlogged.ts';

export const loadDataset = (accountId: string, tz?: string): Dataset => ({
	...datasetOn(accountId, tz, userToday(accountId, tz)),
	units: getUnits(accountId),
	groups: getGroups(accountId)
});

/** All but the units and the groups, which come with functions and so can't be handed out as copies. */
const datasetOn = whileUnchanged(function datasetOn(accountId: string, tz: string | undefined, today: string): Omit<Dataset, 'units' | 'groups'> {
	const s = getSettings(accountId);
	const zone = tz || s.timeZone;

	// Deleted ones waiting to go (Put back can still bring them) are left out, as everywhere else.
	const habits = db.select().from(habit).where(and(eq(habit.accountId, accountId), isNull(habit.deleteAfter))).all();
	const habitIds = habits.map((h) => h.id);
	const ids = db
		.select({ habitId: habitIdentity.habitId, identityId: habitIdentity.identityId })
		.from(habitIdentity)
		.innerJoin(identity, eq(habitIdentity.identityId, identity.id))
		.where(eq(identity.accountId, accountId))
		.all();
	const tasks = db.select().from(task).where(and(eq(task.accountId, accountId), isNull(task.deleteAfter))).orderBy(asc(task.sortOrder)).all();
	const taskIds = tasks.map((t) => t.id);
	const tags = taskIds.length
		? db
				.select({ taskId: taskTag.taskId, name: tag.name, level: taskTag.level })
				.from(taskTag)
				.innerJoin(tag, eq(taskTag.tagId, tag.id))
				.where(inArray(taskTag.taskId, taskIds))
				.all()
		: [];
	const metrics = taskIds.length ? db.select().from(metric).where(inArray(metric.taskId, taskIds)).orderBy(asc(metric.sortOrder)).all() : [];
	const variants = habitIds.length ? db.select().from(variant).where(inArray(variant.habitId, habitIds)).orderBy(asc(variant.sortOrder)).all() : [];
	const slots = variants.length
		? db
				.select()
				.from(slot)
				.where(inArray(slot.variantId, variants.map((v) => v.id)))
				.orderBy(asc(slot.sortOrder))
				.all()
		: [];
	const occs = habitIds.length ? db.select().from(occurrence).where(inArray(occurrence.habitId, habitIds)).all() : [];
	// Values of every log count, finished or not: a day left at 5 of 6 glasses still drank 5.
	const done = occs.filter((o) => o.status !== 'skipped').map((o) => o.id);
	// Large accounts: read entries in chunks so the IN list stays within SQLite's limit.
	const entries: (typeof entry.$inferSelect)[] = [];
	for (let i = 0; i < done.length; i += 900)
		entries.push(...db.select().from(entry).where(inArray(entry.occurrenceId, done.slice(i, i + 900))).all());
	const slips = habitIds.length ? db.select().from(slip).where(inArray(slip.habitId, habitIds)).all() : [];
	const cravings = habitIds.length ? db.select().from(craving).where(inArray(craving.habitId, habitIds)).all() : [];
	const areas = db.select({ id: area.id, name: area.name }).from(area).where(eq(area.accountId, accountId)).all();

	const byId = new Map(habits.map((h) => [h.id, h]));
	const byPeriod = (o: (typeof occs)[number]) => o.status === 'missed' && !o.rollup && placedByPeriod(scheduleAt(byId.get(o.habitId)!, o.date), o.date);

	return {
		today,
		dayStart: s.dayStart,
		measures: getStats(accountId).measures,
		ranges: s.ranges ?? [],
		areas,
		habits: habits.map((h) => ({
			id: h.id,
			name: h.name,
			direction: h.direction,
			scoring: h.scoring,
			areaId: h.areaId,
			earlierAreas: h.earlierAreas ?? null,
			parentId: h.parentId,
			earlierParents: h.earlierParents ?? null,
			startDate: h.startDate,
			archived: h.archived,
			identities: ids.filter((x) => x.habitId === h.id).map((x) => x.identityId),
			cost: h.cost ?? null,
			streakRule: h.streakRule ?? DEFAULT_STREAK_RULE,
			minimumCounts: h.minimumCounts,
			limit: h.limit ?? null,
			...(isGroup(h.schedule as Schedule | null) ? { group: true } : {})
		})),
		tasks: tasks.map((t) => ({
			id: t.id,
			name: t.name,
			areaId: t.areaId,
			parentTaskId: t.parentTaskId,
			archived: t.archived,
			tags: tags.filter((x) => x.taskId === t.id).map((x) => ({ name: x.name, level: x.level }))
		})),
		metrics: metrics.map((m) => ({ id: m.id, taskId: m.taskId, name: m.name, type: m.type, unit: m.unit, repeats: m.repeats, times: m.times, better: m.better, choices: m.choices ?? null, several: m.several, scores: m.scores ?? null, earlierScores: m.earlierScores ?? null })),
		variants: variants.map((v) => ({ id: v.id, habitId: v.habitId, name: v.name })),
		slots: slots.map((x) => ({ id: x.id, variantId: x.variantId, taskId: x.taskId, sets: x.sets, targets: x.targets ?? null, minTargets: x.minTargets ?? null, stretchTargets: x.stretchTargets ?? null, fromLevel: x.fromLevel ?? null })),
		occurrences: occs.map((o) => ({
			id: o.id,
			habitId: o.habitId,
			variantId: o.variantId,
			date: o.date,
			status: o.status,
			level: o.level ?? null,
			picks: o.picks ?? null,
			goals: o.goals ?? null,
			...(o.rollup ? { rollup: o.rollup } : {}),
			...(byPeriod(o) ? { byPeriod: true } : {}),
			// Logged for another day (past-day logging): the finish time says nothing about when it happened.
			time: clockOf(o.finishedAt, o.date, zone, s.dayStart)
		})),
		entries: entries.map((e) => ({ occurrenceId: e.occurrenceId, taskId: e.taskId, values: e.values ?? {}, sortOrder: e.sortOrder, path: e.path })),
		slips: slips.map((x) => ({ habitId: x.habitId, date: x.date, count: x.count, time: x.time })),
		cravings: cravings.map((x) => ({ habitId: x.habitId, date: x.date, time: x.time })),
		parts: partsOfTasks(tasks.map((t) => t.id))
	};
}, 4);

/** The parts inside these Tasks, for the stats engine. */
function partsOfTasks(taskIds: string[]): DsPart[] {
	const out: DsPart[] = [];
	for (let i = 0; i < taskIds.length; i += 900)
		out.push(
			...db
				.select({
					id: taskPart.id,
					taskId: taskPart.taskId,
					childTaskId: taskPart.childTaskId,
					sets: taskPart.sets,
					targets: taskPart.targets,
					minTargets: taskPart.minTargets,
					stretchTargets: taskPart.stretchTargets,
					archived: taskPart.archived
				})
				.from(taskPart)
				.where(inArray(taskPart.taskId, taskIds.slice(i, i + 900)))
				.all()
		);
	return out;
}

/** The time of day a log was finished (HH:MM in the user's zone), or null when it was finished on another day. */
export const clockOf = (at: Date | null, date: string, zone: string | undefined, dayStart = '00:00'): string | null =>
	at && todayIn(zone, dayStart, at) === date ? timeIn(zone, at) : null;

/** The account's fields, for the measures it starts from. */
export const seedFields = (accountId: string): SeedField[] =>
	db
		.select({ taskId: metric.taskId, name: metric.name, type: metric.type, unit: metric.unit, repeats: metric.repeats })
		.from(metric)
		.innerJoin(task, eq(metric.taskId, task.id))
		.where(eq(task.accountId, accountId))
		.orderBy(asc(metric.sortOrder))
		.all();

/** Stats as stored. Before measures were data, the ones that were written in code come first. */
export function getStats(accountId: string): StatsSettings {
	const s = readStats(getSettings(accountId).stats);
	if (s.seeded) return s;
	const fields = seedFields(accountId);
	return { ...s, seeded: true, measures: withSeeds(s.measures, fields, s) };
}

export function saveStats(accountId: string, stats: StatsSettings) {
	saveSettings(accountId, { stats: statsSettings.parse(stats) });
}

/** A starting board has the same id wherever Stats is opened first, so two devices don't end up with two of each. */
const startingId = (b: Board): Board => {
	const id = uuidv5(`board|${b.template}`);
	return { ...b, id, cards: b.cards.map((c, i) => ({ ...c, id: uuidv5(`${id}|${i}`) })) };
};

/** Stored boards, creating the starting ones the first time Stats opens. */
export function boardsOf(accountId: string, P: Prepared): StatsSettings {
	const s = getStats(accountId);
	if (s.boards.length) return s;
	const raw = getSettings(accountId).stats as { boards?: unknown[] } | undefined;
	// Only seed once: someone who deleted every board gets an empty page, not the starters back.
	if (raw && Array.isArray(raw.boards)) return s;
	const boards = startingBoards(P, getViews(accountId).template).map(startingId);
	const next = { ...s, boards, offered: [...new Set([...s.offered, ...boards.map((b) => b.template ?? '')])].filter(Boolean) };
	// Every device starts with the same: what anyone has made of theirs stands.
	carriesOver([], () => saveStats(accountId, next));
	return next;
}

export function ctxFor(today: string, s: StatsSettings, board?: Pick<Board, 'range' | 'filter'>): Ctx {
	return {
		today,
		boardRange: board?.range ?? '30d',
		boardFilter: board?.filter ?? { areas: [], tags: [], habit: null, identity: null, direction: 'all' },
		settings: { muscle: s.muscle, measures: s.measures }
	};
}

export function catalogFor(accountId: string, P: Prepared): Catalog {
	return catalogOf(P, {
		areas: listAreas(accountId).filter((a) => P.ds.areas.some((x) => x.id === a.id)),
		identities: listIdentities(accountId).filter((i) => !P.ds.identitiesLeftOut?.has(i.id)).map((i) => ({ id: i.id, name: i.statement }))
	});
}

/** Everything for one request: the logs, prepared once. `locked`: habits kept from the page (private ones while hidden), left out of every number. */
export function statsContext(accountId: string, tz?: string, locked?: ReadonlySet<string>) {
	// Due days nobody logged count as misses in Stats too, even before Today is opened.
	settleAll(accountId, userToday(accountId, tz));
	const all = loadDataset(accountId, tz);
	const ds = locked?.size ? limitDataset({ ...appActor(accountId, tz), hidden: locked }, all) : all;
	const P = prepare(ds);
	return { ds, P, today: ds.today };
}

/**
 * Stats as a page shows it while these habits are locked: without the cards about them (on a board, a habit's Stats tab or
 * Today), the boards kept to them, and the measures that name what only they log. What a page sends back: shown-stats.ts.
 */
export function statsWithout(accountId: string, s: StatsSettings, locked: ReadonlySet<string> | undefined): StatsSettings {
	if (!locked?.size) return s;
	const actor = { ...appActor(accountId), hidden: locked };
	const u = unseenBy(actor);
	const fields = db.select({ id: metric.id, taskId: metric.taskId }).from(metric).innerJoin(task, eq(metric.taskId, task.id)).where(eq(task.accountId, accountId)).all();
	const seen = cardSeen(actor, u, new Set(fields.filter((m) => !u.tasks.has(m.taskId)).map((m) => m.id)), s.measures);
	const boards = boardsSeen(actor, u, s.boards, seen);
	return {
		...s,
		boards,
		open: boards.some((b) => b.id === s.open) ? s.open : 'last',
		measures: s.measures.filter((m) => !measureUnseen(u, m)),
		habitCards: Object.fromEntries(Object.entries(s.habitCards).map(([h, cards]) => [h, cards.filter(seen)])),
		headlines: Object.fromEntries(Object.entries(s.headlines).filter(([, c]) => seen(c)))
	};
}

export interface StatItem {
	card: StatCard;
	result: CardResult | null;
	warnings: string[];
	rangeKey: string;
}

/** Work out a list of cards for a page, with the warnings the stats rules give for each. */
export function itemsFor(
	cards: StatCard[],
	P: Prepared,
	opts: { catalog: Catalog; stats: StatsSettings; hidden: string[]; today: string; board?: Pick<Board, 'range' | 'filter'> }
): StatItem[] {
	const ctx = ctxFor(opts.today, opts.stats, opts.board);
	return cards.map((card) => {
		const issues = checkCard(card, statCtx(card, opts.catalog, { hidden: opts.hidden, measures: opts.stats.measures }));
		let result: CardResult | null = null;
		try {
			result = computeCard(card, P, ctx);
		} catch (e) {
			console.error('stats card failed', card.id, e);
		}
		return { card, result, warnings: issues.map((i) => i.reason), rangeKey: card.range === 'page' ? ctx.boardRange : card.range };
	});
}

/** Today's headline numbers from habit Stats tabs ("Show on Today"), as text per habit. `locked`: habits kept from the page. */
export function headlineTexts(accountId: string, tz?: string, locked?: ReadonlySet<string>): Record<string, string> {
	// Skip the full read when no picked habit is still there (a headline left from a deleted habit).
	const live = new Set(db.select({ id: habit.id }).from(habit).where(eq(habit.accountId, accountId)).all().map((h) => h.id));
	const s = statsWithout(accountId, getStats(accountId), locked);
	const entries = Object.entries(s.headlines).filter(([habitId]) => live.has(habitId) && !locked?.has(habitId));
	if (!entries.length) return {};
	const { P, today } = statsContext(accountId, tz, locked);
	const ctx = ctxFor(today, s);
	// A number saved without a name (before names were kept) says what it shows, never ": 12 min".
	const catalog = entries.some(([, c]) => !c.title.trim()) ? catalogFor(accountId, P) : null;
	const out: Record<string, string> = {};
	for (const [habitId, card] of entries) {
		if (!P.habits.has(habitId)) continue;
		try {
			const r = computeCard(card, P, ctx);
			const title = card.title.trim() || (catalog ? autoTitle(card, catalog, s.measures) : '');
			out[habitId] = title ? `${title}: ${formatValue(r.total, r.unit, r.kind)}` : formatValue(r.total, r.unit, r.kind);
		} catch (e) {
			console.error('headline card failed', habitId, e);
		}
	}
	return out;
}

export interface Recap {
	date: string;
	text: string;
	best: string | null;
}

/**
 * "Last time" and "best" for the Tasks on the log screen (R3): reads only those Tasks' logs,
 * so opening a log stays quick on a big account. Only logs up to `today` count, so a past
 * day's log shows what came before it. `without`: habits whose logs aren't read (private ones, while hidden).
 */
export function recapFor(accountId: string, taskIds: string[], excludeOcc: string, today: string, without?: ReadonlySet<string>): Record<string, Recap> {
	if (!taskIds.length) return {};
	// Those Tasks and everything inside them, so "3 of 4 steps" counts.
	const parts = partsOfTasks(taskIds);
	const inside = new Set(parts.map((p) => p.childTaskId));
	const tasks = db
		.select()
		.from(task)
		.where(eq(task.accountId, accountId))
		.all()
		.filter((t) => taskIds.includes(t.id) || inside.has(t.id) || (t.parentTaskId && taskIds.includes(t.parentTaskId)));
	const ids = tasks.map((t) => t.id);
	if (!ids.length) return {};
	const metrics = db.select().from(metric).where(inArray(metric.taskId, ids)).all();
	const rows = db
		.select({ e: entry, o: occurrence })
		.from(entry)
		.innerJoin(occurrence, eq(entry.occurrenceId, occurrence.id))
		.where(and(inArray(entry.taskId, ids), eq(occurrence.status, 'done'), ne(occurrence.id, excludeOcc), lte(occurrence.date, today)))
		.all()
		.filter((r) => !without?.has(r.o.habitId));
	const occs = [...new Map(rows.map((r) => [r.o.id, r.o])).values()];
	const habitIds = [...new Set(occs.map((o) => o.habitId))];
	const habits = habitIds.length ? db.select().from(habit).where(and(eq(habit.accountId, accountId), inArray(habit.id, habitIds))).all() : [];
	const ds: Dataset = {
		today,
		ranges: [],
		areas: [],
		habits: habits.map((h) => ({ id: h.id, name: h.name, direction: h.direction, areaId: h.areaId, startDate: h.startDate, archived: h.archived, identities: [], cost: null, streakRule: DEFAULT_STREAK_RULE, minimumCounts: true, limit: null })),
		tasks: tasks.map((t) => ({ id: t.id, name: t.name, areaId: t.areaId, parentTaskId: t.parentTaskId, archived: t.archived, tags: [] })),
		metrics: metrics.map((m) => ({ id: m.id, taskId: m.taskId, name: m.name, type: m.type, unit: m.unit, repeats: m.repeats, times: m.times, better: m.better, choices: m.choices ?? null, several: m.several, scores: m.scores ?? null, earlierScores: m.earlierScores ?? null })),
		variants: [],
		slots: [],
		occurrences: occs.map((o) => ({ id: o.id, habitId: o.habitId, variantId: null, date: o.date, status: o.status, level: o.level ?? null, picks: null, time: null })),
		entries: rows.map((r) => ({ occurrenceId: r.e.occurrenceId, taskId: r.e.taskId, values: r.e.values ?? {}, sortOrder: r.e.sortOrder, path: r.e.path })),
		parts,
		slips: [],
		cravings: []
	};
	const P = prepare(ds);
	const out: Record<string, Recap> = {};
	for (const id of taskIds) {
		const logs = P.logsByTask.get(id) ?? [];
		const last = logs.at(-1);
		if (!last) continue;
		out[id] = { date: last.occ.date, text: describeLog(last, P), best: bestOf(P, id) };
	}
	return out;
}

/** The best a Task has done: the top of what a row counts with a ×, else the top value of its first number field. */
function bestOf(P: Prepared, taskId: string): string | null {
	const logs = P.logsByTask.get(taskId) ?? [];
	const rep = inReadingOrder((P.metricsByTask.get(taskId) ?? []).filter((x) => x.repeats && ['number', 'duration', 'count'].includes(x.type)));
	const [first, second] = rep;
	if (first && second?.times) {
		const sign = first.better === 'less' ? -1 : 1;
		let top: { v: number; times: number } | null = null;
		for (const l of logs)
			for (const s of setsIn(l.sets)) {
				const v = Number(s[first.id]);
				const n = Number(s[second.id]);
				if (!Number.isFinite(v) || !Number.isFinite(n) || !n) continue;
				if (!top || (v - top.v) * sign > 0 || (v === top.v && n > top.times)) top = { v, times: n };
			}
		return top ? `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(top.v)}${first.unit ? ` ${first.unit}` : ''} × ${top.times}` : null;
	}
	const numbers = (P.metricsByTask.get(taskId) ?? []).filter((x) => !x.repeats && ['number', 'duration', 'count'].includes(x.type));
	const m = numbers[0];
	if (!m) return null;
	// Where less is better the best is the lowest, and a logged 0 (no cigarettes) is the best there is.
	const less = m.better === 'less';
	const vs = logs
		.flatMap((l) => singleRows(l).map((row) => row[m.id]))
		.filter((v) => v !== '' && v !== null && v !== undefined)
		.map(Number)
		.filter((v) => Number.isFinite(v) && (less ? v >= 0 : v > 0));
	if (!vs.length) return null;
	const best = less ? Math.min(...vs) : Math.max(...vs);
	const text = formatValue(best, m.type === 'duration' ? (m.unit || 'min') : (m.unit ?? ''), m.type === 'duration' && (!m.unit || m.unit === 'min') ? 'duration' : 'number');
	// The field's name only tells which of several numbers it is ("142 mmHg top"); alone it repeats the unit ("2 cigarettes cigarettes").
	return numbers.length > 1 && !text.toLowerCase().includes(m.name.toLowerCase()) ? `${text} ${m.name.toLowerCase()}` : text;
}
