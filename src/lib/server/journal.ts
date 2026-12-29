// The journal on the server: day notes, and the feed of everything written per day (journal
// fields, log notes, slip notes, the day note). Private: nothing here is ever exported as a
// template or shared; only the owner's Markdown export reads it.
import { and, asc, eq, gte, isNotNull, isNull, lte } from 'drizzle-orm';
import { db } from './db';
import { dayNote, entry, habit, metric, occurrence, slip, task } from './db/schema';
import { NOTE_MAX } from '#lib/forms.ts';
import type { JournalDay, JournalItem } from '#lib/journal.ts';
import { noteOf } from '#lib/row-note.ts';
import { seating, seatName } from '#lib/set-kind.ts';
import { optionName, scoresOn, type ChoiceOption, type EarlierScores, type Scores } from '#lib/options.ts';
import { byName } from './db/order';

/** A day's note and when it was last written, or nothing. */
export const dayNoteOn = (accountId: string, date: string) =>
	db.select({ text: dayNote.text, updatedAt: dayNote.updatedAt }).from(dayNote).where(and(eq(dayNote.accountId, accountId), eq(dayNote.date, date))).get();

export const getDayNote = (accountId: string, date: string): string => dayNoteOn(accountId, date)?.text ?? '';

/** Save the day note; an empty note removes the day's row. */
export function saveDayNote(accountId: string, date: string, text: string, updatedAt = new Date()) {
	const t = text.slice(0, NOTE_MAX);
	if (!t.trim()) {
		db.delete(dayNote).where(and(eq(dayNote.accountId, accountId), eq(dayNote.date, date))).run();
		return;
	}
	db.insert(dayNote)
		.values({ accountId, date, text: t, updatedAt })
		.onConflictDoUpdate({ target: [dayNote.accountId, dayNote.date], set: { text: t, updatedAt } })
		.run();
}

export interface JournalRange {
	from: string;
	to: string;
}

/**
 * Every day in the range with something written, newest first. A day with only a scored
 * answer (a mood, no words) is kept too: the journal habit can be done with just a mood.
 * `without`: habits kept from the page, whose writing, answers and slips are left out.
 */
export function loadJournal(accountId: string, range: JournalRange, opts: { today?: string; without?: ReadonlySet<string> } = {}): JournalDay[] {
	const seen = (h: { habitId: string }) => !opts.without?.has(h.habitId);
	const days = new Map<string, JournalDay>();
	const day = (date: string) => days.get(date) ?? days.set(date, { date, items: [], moods: [], done: [] }).get(date)!;
	const inRange = (col: Parameters<typeof gte>[0]) => and(gte(col, range.from), lte(col, range.to));
	const back = encodeURIComponent('/history?notes');

	for (const n of db
		.select()
		.from(dayNote)
		.where(and(eq(dayNote.accountId, accountId), inRange(dayNote.date)))
		.all()) {
		day(n.date).items.push({
			kind: 'day',
			title: 'Day note',
			habitId: null,
			habit: null,
			text: n.text,
			href: opts.today && n.date >= opts.today ? '/' : `/?day=${n.date}`
		});
	}

	const occs = db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, notes: occurrence.notes, habitId: habit.id, habit: habit.name })
		.from(occurrence)
		.innerJoin(habit, eq(occurrence.habitId, habit.id))
		.where(and(eq(habit.accountId, accountId), inRange(occurrence.date)))
		.orderBy(asc(habit.sortOrder), asc(byName))
		.all()
		.filter(seen);
	// Joined on the account and the dates, not passed as a list of ids: a search or the export
	// reads years of logs, more than SQLite takes as parameters.
	const byOcc = new Map<string, { taskId: string; values: Record<string, unknown> }[]>();
	/** What is written on a row of a Task ("Bench press, set 2"), by log. */
	const onRows = new Map<string, { title: string; text: string }[]>();
	if (occs.length) {
		const seats = new Map<string, ReturnType<typeof seating>>();
		for (const e of db
			.select({ occurrenceId: entry.occurrenceId, taskId: entry.taskId, path: entry.path, values: entry.values, task: task.name, rowOne: task.rowOne })
			.from(entry)
			.innerJoin(task, eq(entry.taskId, task.id))
			.innerJoin(occurrence, eq(entry.occurrenceId, occurrence.id))
			.innerJoin(habit, eq(occurrence.habitId, habit.id))
			.where(and(eq(habit.accountId, accountId), inRange(occurrence.date)))
			.orderBy(asc(entry.sortOrder))
			.all()) {
			if (e.values._summary !== true) {
				const at = `${e.occurrenceId} ${e.path ?? e.taskId}`;
				const seat = (seats.get(at) ?? seats.set(at, seating()).get(at)!)(e.values);
				const text = noteOf(e.values);
				if (text) (onRows.get(e.occurrenceId) ?? onRows.set(e.occurrenceId, []).get(e.occurrenceId)!).push({ title: `${e.task}, ${seatName(seat, e.rowOne)}`, text });
				continue;
			}
			const list = byOcc.get(e.occurrenceId) ?? byOcc.set(e.occurrenceId, []).get(e.occurrenceId)!;
			list.push(e);
		}
	}
	const taskIds = [...new Set([...byOcc.values()].flat().map((e) => e.taskId))];
	const byTask = new Map<
		string,
		{ id: string; name: string; type: string; choices: ChoiceOption[] | null; scores: Scores | null; earlierScores: EarlierScores[] | null }[]
	>();
	if (taskIds.length) {
		for (const m of db
			.select({
				id: metric.id,
				taskId: metric.taskId,
				name: metric.name,
				type: metric.type,
				repeats: metric.repeats,
				choices: metric.choices,
				scores: metric.scores,
				earlierScores: metric.earlierScores
			})
			.from(metric)
			.innerJoin(task, eq(metric.taskId, task.id))
			.where(eq(task.accountId, accountId))
			.orderBy(asc(metric.sortOrder))
			.all()) {
			if (m.repeats || (m.type !== 'text' && m.type !== 'choice')) continue;
			const list = byTask.get(m.taskId) ?? byTask.set(m.taskId, []).get(m.taskId)!;
			list.push(m);
		}
	}

	for (const o of occs) {
		const d = day(o.date);
		if (o.status === 'done') d.done.push(o.habit);
		const href = `/log/${o.id}?back=${back}`;
		const wrote: JournalItem[] = [];
		const answers: JournalDay['moods'] = [];
		for (const e of byOcc.get(o.id) ?? []) {
			for (const m of byTask.get(e.taskId) ?? []) {
				const v = e.values[m.id];
				if (typeof v !== 'string' || !v.trim()) continue;
				if (m.type === 'text') wrote.push({ kind: 'field', title: `${o.habit} · ${m.name}`, habitId: o.habitId, habit: o.habit, text: v, href });
				// A Choice holds its option's id: the answer is the option's name and that day's number.
				else answers.push({ field: m.name, value: optionName(m.choices, v) ?? v, score: scoresOn(m.scores, m.earlierScores, o.date)[v] ?? null });
			}
		}
		for (const r of onRows.get(o.id) ?? []) wrote.push({ kind: 'row', title: `${o.habit} · ${r.title}`, habitId: o.habitId, habit: o.habit, text: r.text, href });
		if (o.notes?.trim()) wrote.push({ kind: 'log', title: `${o.habit} · Notes`, habitId: o.habitId, habit: o.habit, text: o.notes, href });
		d.items.push(...wrote);
		// Choice answers count as the day's mood when they sit with writing, or carry a number.
		d.moods.push(...answers.filter((a) => wrote.length || a.score !== null));
	}

	for (const s of db
		.select({ date: slip.date, notes: slip.notes, habitId: habit.id, habit: habit.name })
		.from(slip)
		.innerJoin(habit, eq(slip.habitId, habit.id))
		.where(and(eq(habit.accountId, accountId), inRange(slip.date), isNotNull(slip.notes)))
		.orderBy(asc(slip.createdAt))
		.all()
		.filter(seen)) {
		if (!s.notes?.trim()) continue;
		day(s.date).items.push({ kind: 'slip', title: `${s.habit} · Slip`, habitId: s.habitId, habit: s.habit, text: s.notes, href: `/habits/${s.habitId}/chain` });
	}

	return [...days.values()].filter((d) => d.items.length || d.moods.length).sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Does the account already have a journal: a long text field with daily prompts, as the Journaling template makes? A
 * long field without prompts (a drawing's "What I learned") is notes on that habit, not a journal.
 */
export function hasJournal(accountId: string): boolean {
	return db
		.select({ prompts: metric.prompts })
		.from(metric)
		.innerJoin(task, eq(metric.taskId, task.id))
		.where(and(eq(task.accountId, accountId), eq(metric.long, true), eq(task.archived, false), isNull(task.deleteAfter)))
		.all()
		.some((m) => (m.prompts ?? []).length > 0);
}
