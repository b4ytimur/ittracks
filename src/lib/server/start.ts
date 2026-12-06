// A habit from the sentence it was said in: the habit (or tracker), the Task its amount is logged on, and
// the part of the day it names. Its Undo takes all of it back.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { firstError, habitForm, noteDefaults, rowWords, taskForm, type ScheduleForm } from '#lib/forms.ts';
import { DEFAULT_RANGES } from '#lib/engine/day.ts';
import { overlappingRanges } from '#lib/rules/settings.ts';
import { listHabits, saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { getSettings, getUnits, saveSettings } from './settings';
import { trash } from './trash';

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
	time: z
		.string()
		.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
		.nullable(),
	stop: z.boolean(),
	/** Something to keep track of: a tracker, with one field to log and nothing done or missed. */
	track: z.boolean().default(false),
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
}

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
		const f = habitForm.safeParse({ name: s.name, direction: 'break', startDate: today, variants: [], schedule: null, areaId: s.areaId });
		if (!f.success) return { error: firstError(f.error) };
		return { habit: saveHabit(accountId, null, f.data, today)!, task: null, name: s.name, part: null };
	}
	const variantId = randomUUID();
	const days = s.days;
	const schedule: ScheduleForm =
		days.kind === 'every'
			? { kind: 'interval', every: days.every, start: today, variantId }
			: days.kind === 'times'
				? { kind: 'frequency', times: days.times, period: days.period, variantId }
				: { kind: 'weekly', days: Object.fromEntries([...new Set(days.days)].map((d) => [String(d), variantId])) };
	let task: string | null = null;
	const metricId = randomUUID();
	// A tracker always has its field to log; a habit has one when an amount was said.
	const metric = (() => {
		if (s.track) return { ...trackedField(accountId, s.name, s.unit), prefill: 'last' as const };
		if (s.amount === null) return null;
		const units = getUnits(accountId);
		const type = units.isTime(s.unit) ? ('duration' as const) : units.find(s.unit) || !Number.isInteger(s.amount) ? ('number' as const) : ('count' as const);
		const field = s.unit && !units.find(s.unit) ? s.unit.charAt(0).toUpperCase() + s.unit.slice(1) : (units.kindOf(s.unit)?.name ?? 'Amount');
		return { name: field, type, unit: s.unit ?? '', prefill: 'target' as const };
	})();
	if (metric) {
		const f = taskForm.safeParse({
			name: s.name,
			restTimerEnabled: false,
			restTimerSeconds: 90,
			...rowWords(),
			tags: [],
			parts: [],
			areaId: s.areaId,
			metrics: [{ id: metricId, ...metric, repeats: false, choices: [], step: null, required: false, quick: true, ...noteDefaults() }]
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
		variants: [{ id: variantId, name: 'Main', slots: task ? [{ id: randomUUID(), taskId: task, fillRule: null, sets: null, targets: s.track || s.amount === null ? {} : { [metricId]: s.amount } }] : [] }],
		schedule,
		areaId: s.areaId,
		cue: { time: s.time, place: null, afterHabitId: null, afterText: null, range: null, ...(cue ? ('range' in cue ? { range: cue.range } : cue) : {}) }
	});
	if (!f.success) return { error: firstError(f.error) };
	return { habit: saveHabit(accountId, null, f.data, today)!, task, name: s.name, part: cue && 'made' in cue ? (cue.made ?? null) : null };
}

/** Take back what was just started: the habit, its Task and the part of the day it made, for as long as a delete can be undone. A part another habit uses by then stays. */
export function unstart(accountId: string, habit: string, task: string | null, today: string, part: string | null = null): boolean {
	const gone = !!trash(accountId, 'habit', habit, today);
	if (task) trash(accountId, 'task', task, today);
	if (gone && part) {
		const used = listHabits(accountId, { archived: true }).some((h) => h.id !== habit && h.cue?.range?.trim().toLowerCase() === part.trim().toLowerCase());
		const ranges = getSettings(accountId).ranges;
		if (!used && ranges.some((r) => r.name === part)) saveSettings(accountId, { ranges: ranges.filter((r) => r.name !== part) });
	}
	return gone;
}
