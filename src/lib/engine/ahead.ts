// What is due on days still to come. Each habit's own schedule is asked day by day, as if what is due on a day gets done
// on it, so a rotation goes round. "Three times a week" has no days of its own: it is told apart, with what is left of it.
import { addDays, weekStart, type ISODate } from './dates';
import { dueOn, isFollow, isGroup, planOn, type Done, type Schedule } from './schedule';
import { flatten } from './tree';
import { scheduleOn, type EarlierSchedule } from './unlogged';

export interface AheadHabit {
	id: string;
	/** The group or routine it sits in. */
	parentId: string | null;
	startDate: ISODate;
	schedule: Schedule;
	/** Schedules an edit replaces from a later day on. */
	earlier?: EarlierSchedule[] | null;
	/** What was done or skipped, up to the day before `from`. */
	history: Done[];
}

export interface AheadDue {
	id: string;
	variantId: string;
}

/** Due some times in a week or a month, on days of your choice. */
export interface AheadAnyDay {
	id: string;
	times: number;
	period: 'week' | 'month';
	/** Still to do in the week or month `today` is in. */
	left: number;
}

export interface Ahead {
	days: { date: ISODate; due: AheadDue[] }[];
	anyDay: AheadAnyDay[];
}

/** So many times that no day is free: due every day. */
const everyDay = (s: { times: number; period: 'week' | 'month' }) => s.times >= (s.period === 'week' ? 7 : 31);

/**
 * The days after `today`, as many as `count`, each with what is due on it. A group is due through the habits inside it,
 * so it never stands here itself; a habit that follows its routine is due when that is.
 */
export function dueAhead(habits: AheadHabit[], today: ISODate, count: number, paused: (id: string, date: ISODate) => boolean = () => false): Ahead {
	// A routine before the habits inside it, as those ask what it has due.
	const inOrder = flatten(habits).map((x) => x.node);
	const past = new Map(habits.map((h) => [h.id, [...h.history]]));
	const placed = habits.map((h) => h.id);
	const days: Ahead['days'] = [];
	for (let n = 1; n <= count; n++) {
		const date = addDays(today, n);
		const due = new Map<string, string>();
		for (const h of inOrder) {
			if (isGroup(h.schedule) || date < h.startDate || paused(h.id, date)) continue;
			const s = scheduleOn(h.schedule, h.earlier, date);
			const plan = planOn(s, date);
			if (plan.kind === 'frequency' && !everyDay(plan)) continue;
			const history = past.get(h.id)!;
			const variantId = dueOn(s, history, date, isFollow(s) ? () => (h.parentId && due.get(h.parentId)) ?? null : undefined);
			if (variantId === null) continue;
			due.set(h.id, variantId);
			history.push({ date, variantId, status: 'done' });
		}
		days.push({ date, due: [...due].map(([id, variantId]) => ({ id, variantId })).sort((a, b) => placed.indexOf(a.id) - placed.indexOf(b.id)) });
	}
	const anyDay: AheadAnyDay[] = [];
	for (const h of habits) {
		if (isGroup(h.schedule)) continue;
		// By the plan of the first day ahead it runs on; one that is paused or over all the way says nothing.
		const at = days.find((d) => d.date >= h.startDate && !paused(h.id, d.date))?.date;
		if (!at) continue;
		const plan = planOn(scheduleOn(h.schedule, h.earlier, at), at);
		if (plan.kind !== 'frequency' || everyDay(plan)) continue;
		const from = plan.period === 'week' ? weekStart(today) : `${today.slice(0, 8)}01`;
		const done = h.history.filter((x) => x.status === 'done' && x.date >= from && x.date <= today).length;
		anyDay.push({ id: h.id, times: plan.times, period: plan.period, left: Math.max(0, plan.times - done) });
	}
	return { days, anyDay };
}

/** Whether a day missed moves what comes after it: a rotation that waits, now or in one of its phases. */
export const waits = (s: Schedule): boolean =>
	s.kind === 'phases' ? s.phases.some((p) => waits(p.schedule)) : s.kind === 'rotation' && s.step === 'variant' && s.onMiss === 'wait';
