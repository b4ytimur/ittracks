// A habit from the sentence it was said in: the habit (or tracker), the Task its amount (or each of its times) is logged on, and
// the part of the day it names. Its Undo takes all of it back.
import { randomUUID } from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { firstError, habitForm, noteDefaults, rowWords, sameDayFor, taskForm, type ScheduleForm } from '#lib/forms.ts';
import { DEFAULT_RANGES } from '#lib/engine/day.ts';
import { overlappingRanges } from '#lib/rules/settings.ts';
import { db } from './db';
import { undoSnapshot } from './db/schema';
import { listHabits, saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { getSettings, getUnits, saveSettings } from './settings';
import { trash } from './trash';

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const saidSchema = z.object({
	name: z.string().trim().min(1, 'Say what you want to track').max(120),
	amount: z.number().positive().max(1e9).nullable(),
	unit: z.string().trim().max(20).nullable(),
	days: z.discriminatedUnion('kind', [
		z.object({ kind: z.literal('every'), every: z.number().int().min(1).max(365) }),
		z.object({ kind: z.literal('days'), days: z.array(z.number().int().min(0).max(6)).min(1).max(7) }),
		z.object({ kind: z.literal('times'), times: z.number().int().min(1).max(31), period: z.enum(['week', 'month']) })
	]),
	part: z.enum(['Morning', 'Afternoon', 'Evening', 'Night']).nullable(),
	time: clock.nullable(),
	/** Its times after that one, for something done several times a day (engine/moments.ts). */
	more: z.array(clock).max(11).default([]),
	stop: z.boolean(),
	/** Something to keep track of: a tracker, with one field to log and nothing done or missed. */
	track: z.boolean().default(false),
	/** Something to stop, allowed this many times a day or week. */
	limit: z.object({ max: z.number().int().min(0).max(1000), period: z.enum(['day', 'week']) }).nullable().default(null),
	/** The Area it goes in. */
	areaId: z.string().uuid().nullable().default(null)
});

/** What a sentence started, for its Undo: the habit, its Task, and the part of the day it made. */
export interface Started {
	habit: string;
	task: string | null;
	name: string;
	/** A part of the day made for it, with its hours: "Evening, 17:00–22:00". */
	part: { name: string; start: string; end: string } | null;
	/** The server's own note of what it made, which its Undo names: the browser never says what goes. */
	undo: string;
}

/** What the note holds. Kept with the other Undo notes (src/lib/server/snapshot.ts), and for as long. */
type Kept = { started: Omit<Started, 'name' | 'undo'> };
const KEEP_MS = 24 * 3600_000;

/** Note what a sentence made, for its Undo; returns the note's id. */
function keep(accountId: string, started: Kept['started'], now = Date.now()): string {
	const id = randomUUID();
	db.delete(undoSnapshot).where(and(eq(undoSnapshot.accountId, accountId), lt(undoSnapshot.createdAt, new Date(now - KEEP_MS)))).run();
	db.insert(undoSnapshot).values({ id, accountId, data: { started } satisfies Kept }).run();
	return id;
}

/** What a time field is called, by its unit. */
const TIME_FIELDS: Record<string, string> = { s: 'Seconds', min: 'Minutes', h: 'Hours' };

/** The part's own name in the account, made when it isn't there (`made`); or the time it starts, when its hours are taken. */
function cueFor(accountId: string, part: string): { range: string; made?: Started['part'] } | { time: string } {
	const s = getSettings(accountId);
	const own = s.ranges.find((r) => r.name.trim().toLowerCase() === part.toLowerCase());
	if (own) return { range: own.name };
	const plain = DEFAULT_RANGES.find((r) => r.name === part)!;
	const next = [...s.ranges, plain];
	if (overlappingRanges(next) || next.length > 12) return { time: plain.start };
	saveSettings(accountId, { ranges: next });
	return { range: part, made: { ...plain } };
}

/** The one field a tracker logs: in the unit said, or the kind its name is ("weight" in kg), or a time ("hours slept"), or a number. */
function trackedField(accountId: string, name: string, unit: string | null) {
	const units = getUnits(accountId);
	const first = name.split(' ')[0];
	const kind = unit ? units.kindOf(unit) : (units.kinds.find((k) => !k.off && k.name.toLowerCase() === name.toLowerCase()) ?? null);
	const shown = unit ?? (kind ? units.shown(kind.id) : units.isTime(first) ? units.find(first)!.name : '');
	return { name: kind && !unit ? kind.name : name, type: units.isTime(shown) ? ('duration' as const) : ('number' as const), unit: shown };
}

export function startHabit(accountId: string, raw: unknown, today: string): Started | { error: string } {
	const p = saidSchema.safeParse(raw);
	if (!p.success) return { error: firstError(p.error) };
	const s = p.data;
	if (s.stop) {
		const limit = s.limit ? { ...s.limit, taper: null, days: null, hours: null, start: today } : null;
		const f = habitForm.safeParse({ name: s.name, direction: 'break', startDate: today, variants: [], schedule: null, areaId: s.areaId, limit });
		if (!f.success) return { error: firstError(f.error) };
		const habit = saveHabit(accountId, null, f.data, today)!;
		return { habit, task: null, name: s.name, part: null, undo: keep(accountId, { habit, task: null, part: null }) };
	}
	const variantId = randomUUID();
	const days = s.days;
	// Every day is every weekday, as the editor says it, not every 1 day.
	const schedule: ScheduleForm =
		days.kind === 'every' && days.every === 1
			? { kind: 'weekly', days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), variantId])) }
			: days.kind === 'every'
				? { kind: 'interval', every: days.every, start: today, variantId }
				: days.kind === 'times'
					? { kind: 'frequency', times: days.times, period: days.period, variantId }
					: { kind: 'weekly', days: Object.fromEntries([...new Set(days.days)].map((d) => [String(d), variantId])) };
	let task: string | null = null;
	const metricId = randomUUID();
	const times = s.time && !s.track ? [null, ...new Set(s.more.filter((t) => t !== s.time))] : [null];
	// A tracker always has its field to log; a habit has one when an amount was said.
	const metric = (() => {
		if (s.track) return { ...trackedField(accountId, s.name, s.unit), prefill: 'last' as const };
		if (s.amount === null) return null;
		const units = getUnits(accountId);
		const type = units.isTime(s.unit) ? ('duration' as const) : units.find(s.unit) || !Number.isInteger(s.amount) ? ('number' as const) : ('count' as const);
		// Time is named by its unit, as the plain Timed Task's Minutes, so the same fields go together in Stats.
		const field = s.unit && !units.find(s.unit) ? s.unit.charAt(0).toUpperCase() + s.unit.slice(1) : type === 'duration' ? (TIME_FIELDS[units.find(s.unit)!.name] ?? 'Minutes') : (units.kindOf(s.unit)?.name ?? 'Amount');
		return { name: field, type, unit: s.unit ?? '', prefill: 'target' as const };
	})();
	// Done several times a day there is a Task to tick at each, also with nothing to fill in.
	if (metric || times.length > 1) {
		const f = taskForm.safeParse({
			name: s.name,
			restTimerEnabled: false,
			restTimerSeconds: 90,
			...rowWords(),
			tags: [],
			parts: [],
			areaId: s.areaId,
			metrics: metric ? [{ id: metricId, ...metric, repeats: false, choices: [], step: null, required: false, quick: true, ...noteDefaults(), sameDay: sameDayFor(metric) }] : []
		});
		if (!f.success) return { error: firstError(f.error) };
		task = saveTask(accountId, null, f.data);
	}
	const cue = s.part && !s.time ? cueFor(accountId, s.part) : null;
	const f = habitForm.safeParse({
		name: s.name,
		direction: 'build',
		scoring: s.track ? 'track' : 'habit',
		startDate: today,
		variants: [{ id: variantId, name: 'Main', slots: task ? times.map((time) => ({ id: randomUUID(), taskId: task, fillRule: null, sets: null, targets: s.track || s.amount === null ? {} : { [metricId]: s.amount }, time })) : [] }],
		schedule,
		areaId: s.areaId,
		cue: { time: s.time, place: null, afterHabitId: null, afterText: null, range: null, ...(cue ? ('range' in cue ? { range: cue.range } : cue) : {}) }
	});
	if (!f.success) return { error: firstError(f.error) };
	const habit = saveHabit(accountId, null, f.data, today)!;
	const part = cue && 'made' in cue ? (cue.made ?? null) : null;
	return { habit, task, name: s.name, part, undo: keep(accountId, { habit, task, part }) };
}

/**
 * Take back what was just started, by the note startHabit kept (`undo`): the habit, its Task and the part of the day
 * it made, for as long as a delete can be undone. The part stays when another habit names it by then, one in the
 * trash too (it can still be put back), or when its hours were changed since: then it is someone's own.
 */
export function unstart(accountId: string, undo: string, today: string): boolean {
	const row = undo ? db.select().from(undoSnapshot).where(and(eq(undoSnapshot.id, undo), eq(undoSnapshot.accountId, accountId))).get() : undefined;
	const made = (row?.data as Partial<Kept> | null | undefined)?.started;
	if (!row || !made?.habit) return false;
	db.delete(undoSnapshot).where(eq(undoSnapshot.id, row.id)).run();
	const gone = unstartNamed(accountId, made.habit, made.task, today);
	const part = made.part;
	if (gone && part) {
		const same = (name: string | null | undefined) => name?.trim().toLowerCase() === part.name.trim().toLowerCase();
		const used = listHabits(accountId, { archived: true, deleted: true }).some((h) => h.id !== made.habit && same(h.cue?.range));
		const ranges = getSettings(accountId).ranges;
		const left = ranges.filter((r) => !(r.name === part.name && r.start === part.start && r.end === part.end));
		if (!used && left.length < ranges.length) saveSettings(accountId, { ranges: left });
	}
	return gone;
}

/** The habit and its Task by the ids a page names (a page from before the note was kept): those go, never a part of the day. */
export function unstartNamed(accountId: string, habit: string, task: string | null, today: string): boolean {
	const gone = !!trash(accountId, 'habit', habit, today);
	if (task) trash(accountId, 'task', task, today);
	return gone;
}
