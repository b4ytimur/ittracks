// Focus time that went to no habit (focus-time.ts): read with a day, given whole to one of that day's timed habits, given
// back, or deleted. History's own screens and log_focus both call this. Every change answers under an id of its own
// (ops.ts), which is how the day's total knows of it (focus-log.ts focusTotal) and how it is taken back.
import { randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { opApplied } from '../db/schema';
import { focusTotal, type Owned } from '../focus-log';
import { dropFocus, focusByDay, focusLine, keepFocus, timedOn, type FocusLine } from '../focus-time';
import { once } from '../ops';
import { ownedOccurrence } from '../owned';
import { getSettings } from '../settings';
import { contentOf } from '../stale';
import { timeIn, userToday } from '../today';
import type { ISODate } from '#lib/engine/dates.ts';
import { revOf } from '#lib/logrev.ts';
import { ActionError, canSeeHabit, requireScope, type Actor } from './actor';
import { findHabit, onDay, outOfSight } from './day';
import { focusOcc } from './log';

/** Give a stretch to a habit's log, whole. */
export function giveFocus(actor: Actor, op: string, id: string, to: Owned) {
	return once(actor.accountId, op, () =>
		db.transaction(() => {
			const line = dropFocus(actor.accountId, id);
			if (!line) throw new ActionError('not_found', 'That focus time is gone: given or deleted already.');
			const r = onDay(actor, to.occ, () => focusOcc(actor, to.occ, line.minutes));
			if (!r) throw new ActionError('invalid', `${to.habit.name} has no time field to add minutes to.`);
			return { gave: { line, occurrence: to.occ.id, habitId: to.habit.id, habit: to.habit.name, minutes: line.minutes, ...r, rev: revOf(contentOf(to.occ)) } };
		})
	).gave;
}

/** Give's Undo: the stretch is focus time again, under its own id, and its minutes come off the habit's log. */
export function ungiveFocus(actor: Actor, op: string, s: Omit<FocusLine, 'date'>, from: Owned) {
	return once(actor.accountId, op || randomUUID(), () =>
		db.transaction(() => {
			const k = keepFocus(actor.accountId, s, actor.tz);
			if (!k) throw new ActionError('conflict', 'That focus time can’t be put back.');
			// Back already (sent twice): its minutes came off then.
			const r = k.fresh ? onDay(actor, from.occ, () => focusOcc(actor, from.occ, -s.minutes)) : null;
			return { ungave: { line: k.line, occurrence: from.occ.id, habitId: from.habit.id, habit: from.habit.name, minutes: k.fresh ? -s.minutes : 0, ...r, rev: revOf(contentOf(from.occ)) } };
		})
	).ungave;
}

// ---------- by day and id (keys, the MCP server) ----------

const mayAll = (actor: Actor) => !actor.habitIds;
const said = (actor: Actor, l: FocusLine) => ({ ref: `focus:${l.id}`, date: l.date, minutes: l.minutes, ended: timeIn(actor.tz || getSettings(actor.accountId).timeZone, new Date(l.end)) });

/** A day's focus: every minute the timer counted, the goal for a day, and the stretches that went to no habit. None for a key made for some habits. */
export function focusOn(actor: Actor, date: ISODate) {
	if (!mayAll(actor)) return null;
	const lines = focusByDay(actor.accountId, [date]).get(date) ?? [];
	return { minutes: focusTotal(actor.accountId, date, outOfSight(actor)), goal: getSettings(actor.accountId).focusGoal ?? null, toNoHabit: lines.map((l) => said(actor, l)) };
}

/** What was last done with a stretch that is gone: given to a habit's log, or deleted. */
function goneTo(accountId: string, id: string) {
	const line = sql`coalesce(${opApplied.result} ->> '$.gave.line.id', ${opApplied.result} ->> '$.dropped.id')`;
	const r = db.select({ result: opApplied.result }).from(opApplied).where(and(eq(opApplied.accountId, accountId), sql`${line} = ${id}`)).orderBy(desc(opApplied.appliedAt), sql`rowid desc`).get();
	return r?.result as { gave?: { line: FocusLine; occurrence: string }; dropped?: FocusLine } | undefined;
}

export function logFocus(actor: Actor, input: { do: 'give' | 'take_back' | 'remove'; focus: string; habit?: string }) {
	requireScope(actor, 'log');
	if (!mayAll(actor)) throw new ActionError('forbidden', 'Focus time needs a key that may see every habit.');
	const { accountId } = actor;
	const id = input.focus.trim().replace(/^focus:/, '');
	const line = focusLine(accountId, id);
	if (input.do === 'take_back') {
		if (line) throw new ActionError('conflict', 'It is focus time already: it went to no habit.');
		const was = goneTo(accountId, id);
		const from = was?.gave && ownedOccurrence(accountId, was.gave.occurrence);
		if (!was || (was.gave && (!from || !canSeeHabit(actor, from.habit.id)))) throw new ActionError('not_found', 'No focus time with that id was given or removed lately.');
		if (!from) {
			const back = keepFocus(accountId, was.dropped!, actor.tz);
			if (!back) throw new ActionError('conflict', 'That focus time can’t be put back.');
			return { focus: said(actor, back.line) };
		}
		const r = ungiveFocus(actor, randomUUID(), was.gave!.line, from);
		return { focus: said(actor, r.line), habitId: r.habitId, habit: r.habit, minutes: r.minutes };
	}
	if (!line) throw new ActionError('not_found', 'No focus time with that id. today and record day:<date> list it.');
	if (input.do === 'remove') {
		once(accountId, randomUUID(), () => ({ dropped: dropFocus(accountId, id) }));
		return { removed: said(actor, line) };
	}
	const can = timedOn(accountId, line.date, userToday(accountId, actor.tz)).filter((t) => canSeeHabit(actor, t.habitId));
	const names = can.length ? `It can go to: ${can.map((t) => t.name).join(', ')}.` : 'No habit has a log with a time field that day.';
	if (!input.habit) throw new ActionError('invalid', `Say which habit. ${names}`);
	const h = findHabit(actor, input.habit);
	const to = can.find((t) => t.habitId === h.id);
	const o = to && ownedOccurrence(accountId, to.occurrence);
	if (!o) throw new ActionError('invalid', `${h.name} has no log with a time field on ${line.date}. ${names}`);
	const r = giveFocus(actor, randomUUID(), id, o);
	return { habitId: h.id, habit: h.name, date: line.date, minutes: r.minutes, total: r.value, done: r.done };
}
