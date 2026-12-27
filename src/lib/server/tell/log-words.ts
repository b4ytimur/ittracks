// What a day holds, in the few words a row has: read back from what is stored, never from what was asked for.
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { habit, occurrence, slot } from '../db/schema';
import { dayLabel } from '../bulk/report';
import { listLogs, type LogRow } from '../core/read';
import type { Actor } from '../core/actor';
import { dayKey } from '../core/day-copies';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import { counts } from '#lib/engine/scoring.ts';
import type { Line, Row } from '#lib/tell/tell.ts';

export interface HabitDay {
	habitId: string;
	date: ISODate;
}

/** "Running", or "Running, yesterday": a day is only said when it isn't today. */
export const nameOn = (name: string, date: ISODate, today: ISODate): string =>
	date === today ? name : `${name}, ${date === addDays(today, -1) ? 'yesterday' : date === addDays(today, 1) ? 'tomorrow' : dayLabel(date)}`;

export const excerpt = (s: string, most = 120): string => {
	const one = s.replace(/\s+/g, ' ').trim();
	return one.length > most ? `${one.slice(0, most - 1).trimEnd()}…` : one;
};

/** A habit's day as it reads now. */
export interface DayRead {
	habit: string;
	/** Asks for nothing: what is logged is all there is to say, not that it is "done". */
	tracker: boolean;
	/** It has several Tasks, so each is named. With one, its name says nothing the habit's doesn't. */
	several: boolean;
	log: LogRow | null;
}

/** These days as they are stored now, by habit and day. */
export function readDays(actor: Actor, days: HabitDay[]): Map<string, DayRead> {
	const out = new Map<string, DayRead>();
	if (!days.length) return out;
	const ids = [...new Set(days.map((d) => d.habitId))];
	const dates = days.map((d) => d.date).sort();
	const habits = new Map(db.select().from(habit).where(and(eq(habit.accountId, actor.accountId), inArray(habit.id, ids))).all().map((h) => [h.id, h]));
	const variants = new Map(db.select({ habitId: occurrence.habitId, date: occurrence.date, variantId: occurrence.variantId }).from(occurrence).where(and(inArray(occurrence.habitId, ids), inArray(occurrence.date, [...new Set(dates)]))).all().map((o) => [dayKey(o), o.variantId]));
	const used = [...new Set(variants.values())].filter((x) => x !== null);
	const slots = used.length ? db.select({ variantId: slot.variantId }).from(slot).where(inArray(slot.variantId, used)).all() : [];
	const rows = listLogs(actor, { from: dates[0], to: dates.at(-1), habits: ids, all: true }).rows.filter((r) => r.kind === 'log');
	for (const d of days) {
		const h = habits.get(d.habitId);
		if (h) out.set(dayKey(d), { habit: h.name, tracker: !counts(h), several: slots.filter((x) => x.variantId === variants.get(dayKey(d))).length > 1, log: rows.find((r) => r.habitId === d.habitId && r.date === d.date) ?? null });
	}
	return out;
}

/** Each Task of a day with what is logged for it: [name, words]. */
const tasksOf = (r: LogRow | null): [string, string][] =>
	(r?.summary?.split(' | ') ?? []).map((s) => {
		const at = s.indexOf(': ');
		return at < 0 ? ['', s] : [s.slice(0, at), s.slice(at + 2)];
	});

const NOTHING = 'Nothing logged';
const LEVEL: Record<string, string> = { minimum: ' at Minimum', stretch: ' at Stretch' };

/** Where the day stands as a whole: "2 of 8 glasses", "12 pages, done", "Skipped". */
function standing({ log, tracker, several }: DayRead): string {
	if (!log) return NOTHING;
	if (log.status === 'skipped') return 'Skipped';
	const tasks = tasksOf(log);
	const said = tasks.length === 1 && !several ? tasks[0][1] : tasks.map(([n, w]) => `${n}: ${w}`).join('; ');
	const values = said === 'Done' ? '' : said;
	if (tracker) return values || (log.status === 'done' ? 'Logged' : NOTHING);
	if (log.status === 'done') return values ? `${values}, done${LEVEL[log.level ?? ''] ?? ''}` : `Done${LEVEL[log.level ?? ''] ?? ''}`;
	if (log.status === 'missed') return values ? `${values}, missed` : 'Missed';
	const amount = !several && log.progress && !/ steps?$/.test(log.progress) ? log.progress : null;
	return values ? (amount ?? values) : NOTHING;
}

/** What changed on a day, as rows: one for each Task of a habit with several, else one for the habit. */
export function savedRows(was: DayRead, now: DayRead, date: ISODate, today: ISODate, replaced: boolean): Row[] {
	const rows: Row[] = [];
	const before = tasksOf(was.log);
	const after = tasksOf(now.log);
	const fresh = after.filter(([n, w]) => !before.some(([bn, bw]) => bn === n && bw === w));
	if ((now.several || after.length > 1) && fresh.length && now.log?.status !== 'skipped')
		for (const [name, words] of fresh) {
			const old = replaced ? before.find(([n]) => n === name)?.[1] : undefined;
			rows.push({ name: nameOn(`${now.habit} · ${name}`, date, today), what: old ? `${words}, was ${old}` : words });
		}
	else if (standing(was) !== standing(now)) rows.push({ name: nameOn(now.habit, date, today), what: replaced && was.log ? `${standing(now)}, was ${lower(standing(was))}` : standing(now) });
	const note = now.log?.notes?.trim();
	if (note && note !== was.log?.notes?.trim()) rows.push({ name: nameOn(`${now.habit} · Note`, date, today), what: excerpt(added(was.log?.notes ?? '', note)) });
	return rows.length ? rows : [{ name: nameOn(now.habit, date, today), what: standing(now) }];
}

/** The same change as a card asks it. */
export function changeLine(was: DayRead, now: DayRead, date: ISODate, today: ISODate): Line {
	const [a, b] = [standing(was), standing(now)];
	const [an, bn] = [was.log?.notes?.trim() ?? '', now.log?.notes?.trim() ?? ''];
	if (a === b && an !== bn) return { name: nameOn(`${now.habit} · Note`, date, today), ...(an ? { was: excerpt(an) } : {}), now: bn ? excerpt(bn) : 'No note' };
	return { name: nameOn(now.habit, date, today), was: a, now: an && !bn ? `${b}, without its note` : b };
}

/** Only what was put to a note. */
export const added = (was: string, now: string): string => (was.trim() && now.startsWith(was.trimEnd()) ? now.slice(was.trimEnd().length).trim() : now);

const lower = (s: string) => (/^(Done|Skipped|Missed|Logged|Nothing)\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
