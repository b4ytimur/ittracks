// Which reminders are due between two moments. Pure and runtime-neutral: it reads through a
// DueSource and decides, so every sender (a browser's push, the desktop app's notifications, a
// phone later) decides the same way. Claiming a reminder and sending it are the caller's.
import { dayOrder, minutesOf, timeIn, todayIn, type DayRange } from '#lib/engine/day.ts';
import { reminderActions, reminderBody, reminderTime, type Reminder } from '#lib/reminder.ts';
import type { PushMessage } from '#lib/host/protocol.ts';

/** A reminder this late (the computer slept, the server was off) is dropped rather than sent. */
export const LATE_LIMIT_MIN = 120;

export interface DueAccount {
	id: string;
	timeZone: string | undefined;
	dayStart: string;
	ranges: DayRange[];
}

/** What a reminder needs to know about its habit. */
export interface DueHabit {
	id: string;
	name: string;
	direction: string;
	/** Whether it has a schedule: one without has no days to be due on. */
	scheduled: boolean;
	cue: { time?: string | null; range?: string | null; place?: string | null } | null;
	reminder: Reminder | null;
	levels: { enabled: boolean; minimum: string } | null;
	scoring?: string | null;
	/** Private behind a passcode: its reminder never names it, or says its own words or where (src/lib/server/private-lock.ts); quiet: nor that it is private. */
	private?: boolean | 'quiet';
}

export interface DueSource<H extends DueHabit = DueHabit> {
	/** The accounts with somewhere to send to. */
	accounts(): DueAccount[];
	/** An account's habits with their reminder on, not archived. */
	habits(accountId: string): H[];
	/** What was sent for a habit on a day: null when nothing yet. */
	sent(habitId: string, date: string): Sent | null;
	/** The habit's status on a day, once that day has one ('due', 'done', 'skipped', …). */
	status(habitId: string, date: string): string | null;
}

/** A habit's reminder on a day, as it was sent. */
export interface Sent {
	/** HH:MM to send it again, while snoozed. */
	againAt: string | null;
	/** When it went out (ISO); null in rows from before this was recorded, which count as sent. */
	sentAt?: string | null;
}

export interface Due<H extends DueHabit = DueHabit> {
	accountId: string;
	habit: H;
	date: string;
	/** A snoozed reminder coming back, rather than its first time. */
	again: boolean;
	/** One reminder per habit and day, one per time it was moved to, and one return per snooze. */
	key: string;
	/** The day's row as it was read: a sender claims the reminder by changing exactly this row. */
	prev: Sent | null;
	/** Everything but the occurrence, which the sender adds once the day exists. */
	msg: PushMessage;
}

/**
 * The reminders due in (from, to]: each habit's reminder time that falls in that window, on the
 * day it belongs to, plus snoozed ones whose time has come by `to`. A day already done or skipped
 * reminds no one, and neither does a day that was reminded already, unless its reminder went out
 * before the time it has now (the time was moved later): then it goes out again at that time.
 */
export function dueBetween<H extends DueHabit>(src: DueSource<H>, from: Date, to: Date): Due<H>[] {
	const window = Math.round((to.getTime() - from.getTime()) / 60_000);
	if (window <= 0) return [];
	const out: Due<H>[] = [];
	// The start of the window's first minute: the minute boundary is the same in every time zone.
	const base = Math.floor(from.getTime() / 60_000) * 60_000;
	for (const a of src.accounts()) {
		const fromClock = minutesOf(timeIn(a.timeZone, from));
		const today = todayIn(a.timeZone, a.dayStart, to);
		const now = timeIn(a.timeZone, to);
		for (const h of src.habits(a.id)) {
			const time = reminderTime(h, a.ranges);
			if (!time || h.direction !== 'build' || !h.scheduled) continue;
			// Snoozed today: back once its time comes.
			const snoozed = src.sent(h.id, today);
			if (snoozed?.againAt && dayOrder(snoozed.againAt, a.dayStart) <= dayOrder(now, a.dayStart)) {
				if (open(src, h.id, today)) out.push(due(a.id, h, today, true, `${h.id}@${today}+${snoozed.againAt}`, snoozed, snoozed.againAt));
				continue;
			}
			// Its time, if it falls in the window: then the day is the one that moment belongs to.
			const after = (minutesOf(time) - fromClock + 1440) % 1440;
			if (after === 0 || after > window) continue;
			const moment = new Date(base + after * 60_000);
			const date = todayIn(a.timeZone, a.dayStart, moment);
			const sent = src.sent(h.id, date);
			const moved = !!sent && sentBefore(sent, moment);
			if ((sent && !moved) || !open(src, h.id, date)) continue;
			out.push(due(a.id, h, date, false, moved ? `${h.id}@${date}@${time}` : `${h.id}@${date}`, sent, time));
		}
	}
	return out;
}

/** It went out before `moment`, its time now: the time was moved later since. */
const sentBefore = (s: Sent, moment: Date) => !!s.sentAt && Date.parse(s.sentAt) < moment.getTime();

const open = (src: DueSource<DueHabit>, habitId: string, date: string) => {
	const s = src.status(habitId, date);
	return s === null || s === 'due';
};

const due = <H extends DueHabit>(accountId: string, h: H, date: string, again: boolean, key: string, prev: Sent | null, time: string): Due<H> => ({
	accountId,
	habit: h,
	date,
	again,
	key,
	prev,
	msg: h.private
		? { title: 'ittracks', body: `${h.private === 'quiet' ? 'A' : 'A private'} habit is due at ${time}.`, url: '/', tag: `habit-${h.id}`, actions: reminderActions({ ...h, levels: null }) }
		: { title: h.name, body: reminderBody(h), url: '/', tag: `habit-${h.id}`, actions: reminderActions(h) }
});
