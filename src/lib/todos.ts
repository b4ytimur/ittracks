// To-dos: things to do once. They stand on Today's To-dos card, apart from the habits, and never count in the day, a
// streak or a statistic. This says which show where, and it is the only place that does: the card holds what is for now,
// Later what waits for a day or for Someday. One to do by a day doesn't wait: it stands on the card until then. A long list
// doesn't become a wall: what has stood there for more than a week with no day folds into one line. Only days passing fold
// one, never something else being written, and taking some away never puts more than one back.
import { addDays, daysBetween, weekday, weekStart, type ISODate } from './engine/dates';

/**
 * How a to-do comes back once it is done. Every so many days (whole weeks keep their weekday, so every other Thursday
 * stays a Thursday; other numbers count from the day it was done), on some weekdays (0 is Monday), on a day of the month
 * (its last, in a month without that day), or on a day of the year (1 is January).
 */
export type Repeat = { kind: 'every'; every: number } | { kind: 'days'; days: number[] } | { kind: 'month'; day: number } | { kind: 'year'; month: number; day: number };

export interface TodoItem {
	id: string;
	text: string;
	done: boolean;
}
export interface Todo {
	id: string;
	text: string;
	/** The day it is for; none: on the card until it is done, or under Someday. */
	date: ISODate | null;
	/** To do by that day, not on it: it stands on the card until then. Never with a repeat. */
	by: boolean;
	/** HH:MM, of its date. */
	time: string | null;
	someday: boolean;
	/** The day it was put on the card. */
	since: ISODate;
	/** The day it was kept, when the card asked. It stays where it is; only the next question waits for longer. */
	kept: ISODate | null;
	/** Things to tick inside it. */
	list: boolean;
	repeat: Repeat | null;
	doneOn: ISODate | null;
	items: TodoItem[];
	/** When it was written (ms): its place among the others. */
	at: number;
}

export const TODO_MAX = 200;
export const ITEMS_MAX = 100;
/** One with no day that has stood on the card this long is an old one. Two or more fold into a line; one is a line itself. */
export const OLD_AFTER = 7;
export const OLD_SHOWN = 1;
/** After this many days on the card, it asks about the oldest: do it today, keep it, Someday or delete it. */
export const ASK_AFTER = 14;

/** On the card: open and for today, for a day gone by or for no day; or ticked today, so it stays where it was ticked. */
export const isNow = (t: Todo, today: ISODate): boolean => (t.doneOn ? t.doneOn === today : !t.someday && (!t.date || t.by || t.date <= today));

/** Since when it has stood on the card: its day, or the day it was put there, whichever came last. */
export const stood = (t: Todo): ISODate => (t.date && t.date > t.since ? t.date : t.since);

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** By time; those with none after. */
const byTime = (a: Todo, b: Todo) => order(a.time ?? '~', b.time ?? '~');

/** Where one waits: a day, Someday, or among the lists put away to use again. */
export type Waits = ISODate | 'someday' | 'lists';
export interface Shaped {
	/** On the card for today: by time, then those of days gone by. */
	today: Todo[];
	/** On the card for any day: those to do by one, soonest first, then those with none as they were written. */
	any: Todo[];
	/** On the card behind a fold: with no day, and there for more than a week. Newest first. */
	older: Todo[];
	/** Not for now, by day; then Someday, then the lists. */
	later: { waits: Waits; todos: Todo[] }[];
	/** The one the card asks about, if any. */
	ask: Todo | null;
}

/** `todos` as they were written, oldest first. `asked`: the card has asked today already. */
export function shape(todos: Todo[], today: ISODate, asked = false): Shaped {
	// Ticked, one stays where it was until the next day, under Later and behind the fold too: nothing jumps away from the hand.
	const waiting = (t: Todo) => t.someday || (!!t.date && !t.by && t.date > today);
	const on = todos.filter((t) => isNow(t, today) && !waiting(t));
	const ahead = (t: Todo) => t.by && t.date! > today;
	const forToday = on.filter((t) => t.date && t.date >= today && !ahead(t)).sort(byTime);
	const byDay = on.filter(ahead).sort((a, b) => order(a.date!, b.date!) || byTime(a, b));
	const gone = on.filter((t) => t.date && t.date < today).sort((a, b) => order(b.date!, a.date!));
	const free = on.filter((t) => !t.date);
	const old = free.filter((t) => daysBetween(stood(t), today) >= OLD_AFTER);
	const folded = new Set(old.length > OLD_SHOWN ? old : []);
	const by = new Map<Waits, Todo[]>();
	for (const t of todos) {
		if (!waiting(t) || (t.doneOn && t.doneOn !== today)) continue;
		const waits = !t.someday ? t.date! : t.list ? 'lists' : 'someday';
		by.set(waits, [...(by.get(waits) ?? []), t]);
	}
	const rank = (w: Waits) => (w === 'someday' ? '~1' : w === 'lists' ? '~2' : w);
	const quiet = (t: Todo) => (t.kept && t.kept > stood(t) ? t.kept : stood(t));
	const oldest = asked ? null : on.filter((t) => !t.doneOn && daysBetween(quiet(t), today) >= ASK_AFTER).sort((a, b) => order(quiet(a), quiet(b)))[0];
	return {
		today: [...forToday, ...gone],
		any: [...byDay, ...free.filter((t) => !folded.has(t))],
		older: [...folded].sort((a, b) => order(stood(b), stood(a))),
		later: [...by].sort(([a], [b]) => order(rank(a), rank(b))).map(([waits, l]) => ({ waits, todos: l.sort(byTime) })),
		ask: oldest ?? null
	};
}

// ----- changing one -----

/** A new one, as the box read it. Its id, and each line's, is made where it was written, so one sent twice is one. */
export interface NewTodo {
	id: string;
	text: string;
	date: ISODate | null;
	by: boolean;
	time: string | null;
	someday: boolean;
	repeat: Repeat | null;
	items: { id: string; text: string }[];
	at: number;
}
/** What can be set on one. Its day, its time, Someday and how it repeats go together, so none contradicts another. */
export interface TodoSet {
	text?: string;
	when?: { date: ISODate | null; by: boolean; time: string | null; someday: boolean; repeat: Repeat | null };
	/** Kept, when the card asked: it asks again after as long. */
	kept?: true;
	list?: true;
	done?: boolean;
}
export type Change =
	| { do: 'add'; todo: NewTodo }
	| { do: 'set'; id: string; set: TodoSet }
	/** A list's line, ticked or unticked. */
	| { do: 'tick'; id: string; item: string; done: boolean }
	| { do: 'lines'; id: string; items: { id: string; text: string }[] }
	| { do: 'unline'; id: string; item: string }
	/** Another word for a line. */
	| { do: 'reline'; id: string; item: string; text: string }
	/** Every line unticked, to use the list again. */
	| { do: 'untick'; id: string }
	/** Unticked and put away for next time, under Later. `done`: the id of what it leaves behind when it was used (`leaves`). */
	| { do: 'stow'; id: string; done?: string }
	| { do: 'drop'; id: string }
	/** As it was, whole: the Undo of any change, a delete too. `without`: what the change left behind, which goes. */
	| { do: 'put'; todo: Todo; without?: string };

export const idOf = (c: Change): string => ('todo' in c ? c.todo.id : c.id);

/** A day, a time, Someday and a repeat that agree: a time and a repeat are of a day, and Someday has none. */
function agree(w: NonNullable<TodoSet['when']>, today: ISODate): NonNullable<TodoSet['when']> {
	if (w.someday) return { date: null, by: false, time: null, someday: true, repeat: null };
	const date = w.date ?? (w.repeat ? firstDay(w.repeat, today) : null);
	return { date, by: !!date && w.by && !w.repeat, time: date ? w.time : null, someday: false, repeat: date ? w.repeat : null };
}

/** What one is after a change: null once it is deleted, or when there was none to change. The server and the page both ask this. */
export function after(was: Todo | null, c: Change, today: ISODate): Todo | null {
	if (c.do === 'put') return c.todo;
	if (c.do === 'add') {
		if (was) return was;
		const { items, ...t } = c.todo;
		return { ...t, ...agree(t, today), since: today, kept: null, list: items.length > 0, doneOn: null, items: items.map((i) => ({ ...i, done: false })) };
	}
	if (!was || c.do === 'drop') return null;
	const lines = (f: (i: TodoItem) => TodoItem) => ({ ...was, items: was.items.map(f) });
	if (c.do === 'tick') return lines((i) => (i.id === c.item ? { ...i, done: c.done } : i));
	if (c.do === 'lines') return { ...was, list: true, items: [...was.items, ...c.items.filter((n) => !was.items.some((i) => i.id === n.id)).map((i) => ({ ...i, done: false }))] };
	if (c.do === 'reline') return lines((i) => (i.id === c.item ? { ...i, text: c.text } : i));
	if (c.do === 'unline') return { ...was, items: was.items.filter((i) => i.id !== c.item) };
	const fresh = { ...lines((i) => ({ ...i, done: false })), doneOn: null };
	if (c.do === 'untick') return fresh;
	if (c.do === 'stow') return { ...fresh, ...agree({ date: null, by: false, time: null, someday: true, repeat: null }, today), since: today, kept: null };
	const { text, when, kept, list, done } = c.set;
	return {
		...was,
		...(text === undefined ? {} : { text }),
		// Back on the card, or given a day: it starts anew.
		...(when ? { ...agree(when, today), since: today, kept: null } : {}),
		...(kept ? { kept: today } : {}),
		...(list ? { list: true } : {}),
		...(done === undefined ? {} : { doneOn: done ? (was.doneOn ?? today) : null })
	};
}

/** A list put away for next time after it was used leaves itself behind, done today: it was done, and History says so. */
export function leaves(was: Todo | null, c: Change, today: ISODate): Todo | null {
	if (c.do !== 'stow' || !c.done || !was || !(was.doneOn || was.items.some((i) => i.done))) return null;
	return { ...was, id: c.done, someday: false, repeat: null, list: false, items: [], doneOn: was.doneOn ?? today };
}

/** The list after a change, as the page shows it before the server has answered. */
export function applyTo(all: Todo[], c: Change, today: ISODate): Todo[] {
	const id = idOf(c);
	const copy = leaves(all.find((t) => t.id === id) ?? null, c, today);
	const kept = c.do === 'put' && c.without ? all.filter((t) => t.id !== c.without) : all;
	const todos = copy && !kept.some((t) => t.id === copy.id) ? kept.toSpliced(kept.findIndex((t) => t.id === id), 0, copy) : kept;
	const at = todos.findIndex((t) => t.id === id);
	const now = after(todos[at] ?? null, c, today);
	if (at >= 0) return now ? todos.with(at, now) : todos.toSpliced(at, 1);
	if (!now) return todos;
	const place = todos.findLastIndex((t) => t.at <= now.at) + 1;
	return todos.toSpliced(place, 0, now);
}

// ----- coming back -----

const lastOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthDay = (y: number, m: number, d: number): ISODate => new Date(Date.UTC(y, m - 1, Math.min(d, lastOf(y, m)))).toISOString().slice(0, 10);

/** The first day a repeat falls on, from `from` on (that day too). */
export function firstDay(r: Repeat, from: ISODate): ISODate {
	if (r.kind === 'every') return from;
	if (r.kind === 'days') {
		for (let i = 0; i < 7; i++) if (r.days.includes(weekday(addDays(from, i)))) return addDays(from, i);
		return from;
	}
	const [y, m] = from.split('-').map(Number);
	if (r.kind === 'year') {
		const now = monthDay(y, r.month, r.day);
		return now >= from ? now : monthDay(y + 1, r.month, r.day);
	}
	const now = monthDay(y, m, r.day);
	return now >= from ? now : monthDay(m === 12 ? y + 1 : y, (m % 12) + 1, r.day);
}
/** The day after `date` it comes back on, once it was done on `done`. */
export function nextDay(r: Repeat, date: ISODate, done: ISODate): ISODate {
	const after = done > date ? done : date;
	if (r.kind !== 'every') return firstDay(r, addDays(after, 1));
	if (r.every % 7) return addDays(after, r.every);
	return addDays(date, (Math.floor(daysBetween(date, after) / r.every) + 1) * r.every);
}
/** The last day a repeat fell on, up to `to` (that day too). */
function lastDay(r: Exclude<Repeat, { kind: 'every' }>, to: ISODate): ISODate {
	if (r.kind === 'days') return Array.from({ length: 7 }, (_, i) => addDays(to, -i)).find((d) => r.days.includes(weekday(d))) ?? to;
	const [y, m] = to.split('-').map(Number);
	const now = monthDay(y, r.kind === 'year' ? r.month : m, r.day);
	if (now <= to) return now;
	return r.kind === 'year' ? monthDay(y - 1, r.month, r.day) : monthDay(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1, r.day);
}
/** The last day it fell on up to `today`, from its own `date`: a week nobody ticked it is over, and it stands for this one. */
export function latestDay(r: Repeat, date: ISODate, today: ISODate): ISODate {
	if (today <= date) return date;
	if (r.kind === 'every') return addDays(date, Math.floor(daysBetween(date, today) / r.every) * r.every);
	const last = lastDay(r, today);
	return last > date ? last : date;
}
/**
 * One as it stands today. A repeating one nobody ticked stands for its latest day, not for each it missed; a ticked one,
 * for the day it was ticked on. That is worked out and never saved: a device that hasn't heard of a tick would save it
 * for a day that was done.
 */
export function standing(t: Todo, today: ISODate): Todo {
	const date = t.repeat && t.date && latestDay(t.repeat, t.date, t.doneOn ?? today);
	return !date || date === t.date ? t : { ...t, date, since: date, kept: t.kept && t.kept >= date ? t.kept : null };
}
/** Whether two say the same about when. */
export const sameWhen = (a: Todo, b: Todo): boolean => (['date', 'by', 'time', 'someday', 'since', 'kept', 'repeat'] as const).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
/** So often that it is a habit by its nature: every day or two, or on three days of the week and more. */
export const oftenEnough = (r: Repeat): boolean => (r.kind === 'every' ? r.every < 3 : r.kind === 'days' && r.days.length > 2);

const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const nth = (n: number) => `${n}${n > 3 && n < 21 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
export function repeatWords(r: Repeat): string {
	if (r.kind === 'month') return `every month on the ${nth(r.day)}`;
	if (r.kind === 'year') return `every year on ${r.day} ${MONTH[r.month - 1]}`;
	if (r.kind === 'every') return r.every === 1 ? 'every day' : r.every === 7 ? 'every week' : r.every % 7 === 0 ? `every ${r.every / 7} weeks` : `every ${r.every} days`;
	if (r.days.length === 5 && !r.days.includes(5) && !r.days.includes(6)) return 'every weekday';
	const l = r.days.map((d) => DAY[d]);
	return `every ${l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]}`;
}

/** The days a menu offers, soonest first: the weekend while it is still ahead, and the Monday after. */
export function daysAhead(today: ISODate): { label: string; date: ISODate }[] {
	const wd = weekday(today);
	return [
		{ label: 'Tomorrow', date: addDays(today, 1) },
		...(wd < 4 ? [{ label: 'Weekend', date: addDays(weekStart(today), 5) }] : wd === 4 ? [{ label: 'Weekend', date: addDays(today, 2) }] : []),
		...(wd < 6 ? [{ label: 'Next week', date: addDays(weekStart(today), 7) }] : [])
	];
}

const at = (d: ISODate) => new Date(`${d}T12:00:00`);
/** "Fri 15 Jan", as this browser writes it. */
export const shortDay = (d: ISODate): string => at(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
/** A day by its name from here: "today", "tomorrow", else its date; the year too once it is far off. */
export function dayWords(d: ISODate, today: ISODate): string {
	const n = daysBetween(today, d);
	if (n === 0) return 'today';
	if (n === 1) return 'tomorrow';
	if (n === -1) return 'yesterday';
	return Math.abs(n) > 300 ? at(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : shortDay(d);
}
/** The day gone by of one that still waits: "was for yesterday", "was due Tue 12 Jan". Said, never scolded. */
export const sinceWords = (d: ISODate, today: ISODate, by = false): string => `${by ? 'was due' : 'was for'} ${dayWords(d, today)}`;
/** How long the one the card asks about has been here: "2 weeks", "3 months". */
export function longWords(t: Todo, today: ISODate): string {
	const n = daysBetween(stood(t), today);
	const [k, unit] = n < 60 ? [Math.floor(n / 7), 'week'] : [Math.floor(n / 30), 'month'];
	return `${k} ${unit}${k === 1 ? '' : 's'}`;
}
/** "2 of 3", for a list; an empty one says so. */
export const itemWords = (items: TodoItem[]): string => (items.length ? `${items.filter((i) => i.done).length} of ${items.length}` : 'nothing on it yet');
