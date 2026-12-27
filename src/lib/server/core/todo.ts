// todo_add and todo_remove: a to-do from outside the app's own box, by its words and a day, checked and saved exactly as
// one written there (server/todos.ts). To-dos are the person's own words and belong to no habit, so nothing here reads
// one back that wasn't just added, and a key made for some habits only has none.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { changeTodo, REPEAT } from '../todos';
import { getSettings, getViews } from '../settings';
import { timeIn } from '../today';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import { dayOrder } from '#lib/engine/day.ts';
import { isRealDate } from '#lib/engine/backfill.ts';
import { ITEMS_MAX, TODO_MAX, type Todo } from '#lib/todos.ts';
import { isHidden } from '#lib/views.ts';
import { ActionError, requireScope, type Actor } from './actor';
import { todayFor } from './log';

const line = z.string().trim().min(1).max(TODO_MAX);
export const todoInput = z.object({
	text: line.describe('What there is to do, without its day: "Call the dentist".'),
	date: z.string().max(20).optional().describe('YYYY-MM-DD, "today" or "tomorrow". Left out: any day, on the To-dos card until it is done.'),
	by: z.boolean().optional().describe('With date: to do by that day, not on it.'),
	time: z.string().max(5).optional().describe('HH:MM, with date. It reminds then.'),
	someday: z.boolean().optional().describe('Put away under Someday instead of a day.'),
	repeat: REPEAT.optional().describe('How it comes back once done: every (days), days (0 is Monday), month or year.'),
	items: z.array(line).max(ITEMS_MAX).optional().describe('Lines to tick inside it, as on a shopping list.')
});

/** Whether a time of today has gone by, for this account: a to-do set for one then reminds no one. */
export function goneBy(accountId: string, tz?: string): (time: string) => boolean {
	const { timeZone, dayStart = '00:00' } = getSettings(accountId);
	const now = dayOrder(timeIn(tz || timeZone), dayStart);
	return (time) => dayOrder(time, dayStart) <= now;
}

function allowed(actor: Actor) {
	requireScope(actor, 'log');
	if (actor.habitIds) throw new ActionError('forbidden', 'To-dos need a key that may see every habit.');
	if (isHidden(getViews(actor.accountId), 'todos')) throw new ActionError('conflict', 'To-dos are switched off in Settings › Features.');
}

function dayAhead(given: string | undefined, today: ISODate): ISODate | null {
	if (!given) return null;
	const date = given === 'today' ? today : given === 'tomorrow' ? addDays(today, 1) : given;
	if (!isRealDate(date)) throw new ActionError('invalid', `“${given}” is not a date. Use YYYY-MM-DD.`);
	if (date < today) throw new ActionError('invalid', `${date} has gone by. Today is ${today}.`);
	return date;
}

/** Add a to-do. The answer is the to-do as it was saved. */
export function addTodo(actor: Actor, input: z.infer<typeof todoInput>): { todo: Omit<Todo, 'items'> & { items: string[] } } {
	allowed(actor);
	const today = todayFor(actor);
	const date = dayAhead(input.date, today);
	if (input.time && !date && !input.repeat) throw new ActionError('invalid', 'A time needs a date.');
	const todo = {
		id: randomUUID(),
		text: input.text,
		date,
		by: !!input.by,
		time: input.time ?? null,
		someday: !!input.someday,
		repeat: input.repeat ?? null,
		items: (input.items ?? []).map((text) => ({ id: randomUUID(), text })),
		at: Date.now()
	};
	const r = changeTodo(actor.accountId, { do: 'add', todo }, today, Date.now(), goneBy(actor.accountId, actor.tz));
	if ('error' in r) throw new ActionError('invalid', r.error);
	const now = r.now!;
	return { todo: { ...now, items: now.items.map((i) => i.text) } };
}

/** Take one back by the id todo_add gave. */
export function removeTodo(actor: Actor, id: string): { removed: string } {
	allowed(actor);
	const r = changeTodo(actor.accountId, { do: 'drop', id }, todayFor(actor));
	if ('error' in r) throw new ActionError('gone' in r ? 'not_found' : 'invalid', r.error);
	return { removed: id };
}
