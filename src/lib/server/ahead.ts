// What the Look ahead page reads: the days after today with what is due on each (engine/ahead.ts works out which), each
// row with its Variant or the habits inside it, and the to-dos that have that day. Only looked at: nothing is made here.
import { and, asc, eq } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence, variant } from './db/schema';
import { byName } from './db/order';
import { timesPlanned } from './moments';
import { getSettings } from './settings';
import { history, loadToday, pausesOf } from './today';
import { loadTodos } from './todos';
import { dueAhead, waits, type AheadDue } from '#lib/engine/ahead.ts';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import { cueClock, dayOrder } from '#lib/engine/day.ts';
import { pauseOn } from '#lib/engine/pause.ts';
import { isGroup, type Schedule } from '#lib/engine/schedule.ts';
import { counts } from '#lib/engine/scoring.ts';
import { orderByCue } from '#lib/engine/stack.ts';
import { flatten } from '#lib/engine/tree.ts';
import { placedByPeriod } from '#lib/engine/unlogged.ts';

export interface AheadRow {
	habitId: string;
	name: string;
	/** When its cue says; all of them for one done several times that day. */
	times: string[];
	/** The one due, for a habit with several Variants. */
	variant: string | null;
	/** For a group or a routine: what is due inside it, "Gym (Upper A)". */
	inside: string[];
}
export interface AheadDay {
	date: ISODate;
	rows: AheadRow[];
	/** How many count, as Today counts a day: a group or a routine through the habits inside it. */
	count: number;
	todos: { id: string; text: string; time: string | null; by: boolean }[];
}
export interface AheadPage {
	days: AheadDay[];
	/** Due some times in a week or a month, whichever days. */
	anyDay: { habitId: string; name: string; times: number; period: 'week' | 'month'; left: number }[];
	/** Something here moves when a day before it is missed. */
	waits: boolean;
}

/** The `count` days after `today`. `without`: habits it says nothing of (private ones, while they are hidden). */
export function loadAhead(accountId: string, today: ISODate, count: number, opts: { without?: ReadonlySet<string>; todos?: boolean } = {}): AheadPage {
	// Today's own rows are there first (and the days before it judged), as what is due today counts as done here.
	loadToday(accountId, today);
	const all = db
		.select()
		.from(habit)
		.where(and(eq(habit.accountId, accountId), eq(habit.archived, false), eq(habit.direction, 'build')))
		.orderBy(asc(habit.sortOrder), asc(byName))
		.all()
		.filter((h) => h.schedule && counts(h) && !opts.without?.has(h.id));
	const { ranges, dayStart = '00:00' } = getSettings(accountId);
	const pauses = pausesOf(accountId);
	const ahead = dueAhead(
		all.map((h) => {
			const due = db.select({ variantId: occurrence.variantId, status: occurrence.status }).from(occurrence).where(and(eq(occurrence.habitId, h.id), eq(occurrence.date, today))).get();
			const past = history(h.id, addDays(today, 1));
			// "Three times a week" keeps what was really done, as its line says what is left.
			const counted = !placedByPeriod(h.schedule as Schedule, today) && due?.status === 'due' ? [...past, { date: today, variantId: due.variantId, status: 'done' as const }] : past;
			return { id: h.id, parentId: h.parentId, startDate: h.startDate, schedule: h.schedule as Schedule, earlier: h.earlierSchedules, history: counted };
		}),
		today,
		count,
		(id, date) => !!pauseOn(pauses, id, date)
	);

	const byId = new Map(all.map((h) => [h.id, h]));
	const variants = new Map<string, { id: string; name: string }[]>();
	for (const v of db.select({ id: variant.id, name: variant.name, habitId: variant.habitId }).from(variant).innerJoin(habit, eq(variant.habitId, habit.id)).where(and(eq(habit.accountId, accountId), eq(variant.archived, false))).all())
		variants.set(v.habitId, [...(variants.get(v.habitId) ?? []), v]);
	const variantOf = (d: AheadDue) => ((of) => (of.length > 1 ? (of.find((v) => v.id === d.variantId)?.name ?? null) : null))(variants.get(d.id) ?? []);

	const timesOf = (h: (typeof all)[number], d?: AheadDue): string[] => {
		const own = cueClock(h.cue, ranges);
		return timesPlanned(accountId, h.id, d?.variantId) ?? (own ? [own] : []);
	};

	const rowsOf = (due: AheadDue[]): { rows: AheadRow[]; count: number } => {
		const on = new Map(due.map((d) => [d.id, d]));
		// A group stands here while something inside it is due, whatever groups are between them.
		const shown = new Set(on.keys());
		for (const d of due) for (let up = byId.get(d.id)?.parentId; up && byId.has(up) && !shown.has(up); up = byId.get(up)!.parentId) if (isGroup(byId.get(up)!.schedule as Schedule)) shown.add(up);
		const nodes = flatten(all.filter((h) => shown.has(h.id)));
		const rows: (AheadRow & { id: string; afterId: string | null })[] = [];
		let count = 0;
		nodes.forEach(({ node: h, depth }, i) => {
			const d = on.get(h.id);
			const variant = d ? variantOf(d) : null;
			const holds = nodes[i + 1]?.depth > depth;
			if (!holds) count++;
			if (!depth) rows.push({ id: h.id, habitId: h.id, name: h.name, times: timesOf(h, d), variant, inside: [], afterId: h.cue?.afterHabitId ?? null });
			else if (!holds) rows.at(-1)!.inside.push(variant ? `${h.name} (${variant})` : h.name);
		});
		// In the order Today has them, by the clock of a day that may start late.
		const inOrder = orderByCue(rows.map((r) => ({ ...r, time: r.times.length ? String(dayOrder(r.times[0], dayStart)).padStart(4, '0') : null })));
		return { rows: inOrder.map((r) => ({ habitId: r.habitId, name: r.name, times: r.times, variant: r.variant, inside: r.inside })), count };
	};

	const todos = opts.todos ? loadTodos(accountId, today).filter((t) => t.date && t.date > today && !t.someday && !t.doneOn) : [];
	return {
		days: ahead.days.map(({ date, due }) => ({
			date,
			...rowsOf(due),
			todos: todos.filter((t) => t.date === date).map((t) => ({ id: t.id, text: t.text, time: t.time, by: t.by })).sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'))
		})),
		anyDay: ahead.anyDay.map((a) => ({ habitId: a.id, name: byId.get(a.id)!.name, times: a.times, period: a.period, left: a.left })),
		waits: all.some((h) => waits(h.schedule as Schedule))
	};
}
