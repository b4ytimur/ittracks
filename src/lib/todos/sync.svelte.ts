// To-dos on the page: every change shows at once, as the server will make it (todos.ts `after`), and is saved one after
// the other. With no connection it waits with everything else that does (the outbox), and still shows.
import { tick as settled } from 'svelte';
import { refreshAll } from '$app/navigation';
import { onItsWay, outbox, save } from '#lib/outbox.svelte.ts';
import { announce, band, hideBand, keptAs, runAction, showError, showToast, undoWith, type Replayable } from '#lib/toast.svelte.ts';
import { units } from '#lib/units-here.ts';
import { readHabit } from '#lib/say/read.ts';
import type { SaidTodo } from '#lib/say/todo.ts';
import { applyTo, ASK_AFTER, dayWords, isNow, itemWords, repeatWords, type Change, type Repeat, type Todo, type TodoSet } from '#lib/todos.ts';

const URL = '/?/todo';
/** Made here and not in the page's data yet: on its way, or saved and waiting for the page to be read again. */
const made = $state<{ list: { change: Change; on: string; saved: boolean }[] }>({ list: [] });
let last: Promise<unknown> = Promise.resolve();

/** The to-dos as they are with what was changed here. */
export function shown(todos: Todo[], today: string): Todo[] {
	const waiting = outbox.items
		.filter((q) => q.url === URL && !q.refused)
		.map((q) => ({ change: JSON.parse(q.fields.find(([k]) => k === 'change')![1]) as Change, on: q.fields.find(([k]) => k === 'on')?.[1] ?? today }));
	return [...waiting, ...made.list].reduce((l, m) => applyTo(l, m.change, m.on), todos);
}

/** Make a change. One the server refuses is taken back, and the band says why. */
export function make(change: Change, on: string, label: string): Promise<boolean> {
	made.list.push({ change: $state.snapshot(change) as Change, on, saved: false });
	const m = made.list.at(-1)!;
	// `op`: each is its own save, so a second change of one never takes the first one's place.
	const fields: [string, string][] = [['change', JSON.stringify(m.change)], ['on', on], ['op', crypto.randomUUID()]];
	const landed = onItsWay(URL, fields, label);
	const run = last.then(async () => {
		const a = await save(URL, fields, label);
		landed();
		if (a.kind === 'saved') m.saved = true;
		else made.list = made.list.filter((x) => x !== m);
		if (a.kind === 'refused') showError(a.why);
		// The page is read again once, after the last of a row of changes.
		if (made.list.length && made.list.every((x) => x.saved)) {
			const these = made.list;
			await refreshAll();
			made.list = made.list.filter((x) => !these.includes(x));
		}
		return a.kind !== 'refused';
	});
	last = run.catch(() => {});
	return run;
}

const line = (text: string) => ({ id: crypto.randomUUID(), text });
/** Undone, one stands where it stood: the focus, whose button went with the band's line, goes to it, and it comes into view. */
async function show(id: string) {
	await settled();
	const row = document.querySelector<HTMLElement>(`#todos [data-key="${id}"] .text`);
	(row ?? document.querySelector<HTMLElement>('#todos .todo-slot'))?.focus({ preventScroll: true });
	row?.scrollIntoView({ block: 'nearest' });
}
const undoTo = (change: Change, on: string): Replayable =>
	keptAs(() => {
		const made = make(change, on, 'Undo');
		if (change.do === 'put') void show(change.todo.id);
		return made;
	}, { action: URL, fields: { change: JSON.stringify(change), on } });
/** Say a change to one, with the way back to how it was. */
const said = (text: string, was: Todo, on: string, without?: string) => showToast(text, undoTo({ do: 'put', todo: was, ...(without ? { without } : {}) }, on), `todo:${was.id}`);
/** A tick is taken back on its own box, so the band has nothing to say; but one about an earlier change to a to-do would now
 * undo something else than the last thing done, so it folds away. It is still there to open. */
function aside() {
	if (band.entries[0]?.subject?.startsWith('todo:')) hideBand();
}

/** Where one was put, after its name: "to today at 15:00", "to Fri 22 Jan", "to Someday". */
function whereTo(t: Todo, today: string): string {
	if (t.someday) return t.list ? 'away for next time, under Later' : 'to Someday, under Later';
	if (!t.date) return 'to any day';
	const time = t.time ? ` at ${t.time}` : '';
	return `${t.by ? 'to do by' : 'to'} ${dayWords(t.date, today)}${time}${t.repeat ? `, ${repeatWords(t.repeat)}` : ''}${isNow(t, today) ? '' : '. It waits under Later until then'}`;
}

/** Add one as it was read. `beside`: the box says it itself, right where it was written, so the band doesn't. Gives what to say and its Undo. */
export function add(r: SaidTodo, today: string, beside: boolean): { words: string; undo: () => void } {
	const todo = { id: crypto.randomUUID(), text: r.text, date: r.date, by: r.by, time: r.time, someday: r.someday, repeat: r.repeat, items: r.items.map(line), at: Date.now() };
	const [now] = applyTo([], { do: 'add', todo }, today);
	void make({ do: 'add', todo }, today, `Add ${r.text}`);
	const day = now.date && `${dayWords(now.date, today)}${now.time ? ` at ${now.time}` : ''}`;
	const words = `Added ${r.text}${isNow(now, today) ? ` to your To-dos${day ? `, ${now.by ? 'by' : 'for'} ${day}` : ''}` : now.someday ? '. It waits under Later, in Someday' : `. It waits under Later until ${day}`}.`;
	const undo = undoTo({ do: 'drop', id: todo.id }, today);
	if (beside) {
		announce(words);
		aside();
	} else showToast(words, undo, `todo:${todo.id}`);
	return { words, undo: () => (void undo(), announce(`Undone: ${words}`)) };
}

/** Unticked on a later day: it is open again. */
export function bringBack(t: Todo, today: string) {
	void make({ do: 'put', todo: { ...t, doneOn: null } }, today, `Not done: ${t.text}`);
	said(`Not done after all: ${t.text}. It is back on your To-dos.`, t, today);
}
/** Ticked or unticked. The row itself shows it, and a second press takes it back. */
export function tick(t: Todo, today: string) {
	const done = !t.doneOn;
	void make({ do: 'set', id: t.id, set: { done } }, today, `${done ? 'Done' : 'Not done'}: ${t.text}`);
	announce(`${done ? 'Done' : 'Not done'}: ${t.text}.`);
	aside();
}
export function tickLine(t: Todo, item: string, done: boolean, today: string) {
	const change = { do: 'tick' as const, id: t.id, item, done };
	void make(change, today, `Tick on ${t.text}`);
	const [now] = applyTo([t], change, today);
	announce(`${t.text}: ${itemWords(now.items)} done.`);
	aside();
}

/** Another day, time or repeat. */
export function move(t: Todo, when: NonNullable<TodoSet['when']>, today: string) {
	const set = { when };
	void make({ do: 'set', id: t.id, set }, today, `Move ${t.text}`);
	const [now] = applyTo([t], { do: 'set', id: t.id, set }, today);
	said(`Moved ${t.text} ${whereTo(now, today)}.`, t, today);
}
/** Its words, and nothing else: a day typed among them is a word. */
export function rename(t: Todo, text: string, today: string) {
	void make({ do: 'set', id: t.id, set: { text } }, today, `Change ${t.text}`);
	said(`Changed ${t.text} to ${text}.`, t, today);
}
export function keep(t: Todo, today: string) {
	void make({ do: 'set', id: t.id, set: { kept: true } }, today, `Keep ${t.text}`);
	said(`Kept ${t.text}. The card asks about it again in ${ASK_AFTER / 7} weeks.`, t, today);
}
export function drop(t: Todo, today: string) {
	void make({ do: 'drop', id: t.id }, today, `Delete ${t.text}`);
	said(`Deleted ${t.text}.`, t, today);
}
export const makeList = (t: Todo, today: string) => void make({ do: 'set', id: t.id, set: { list: true } }, today, `Make ${t.text} a list`);
export function addLines(t: Todo, texts: string[], today: string) {
	void make({ do: 'lines', id: t.id, items: texts.map(line) }, today, `Add to ${t.text}`);
	said(`Added ${texts.join(', ')} to ${t.text}.`, t, today);
}
export function renameLine(t: Todo, item: string, text: string, today: string) {
	void make({ do: 'reline', id: t.id, item, text }, today, `Change a line of ${t.text}`);
	said(`Changed ${t.items.find((i) => i.id === item)?.text} to ${text}.`, t, today);
}
export function dropLine(t: Todo, item: string, today: string) {
	void make({ do: 'unline', id: t.id, item }, today, `Take off ${t.text}`);
	said(`Took ${t.items.find((i) => i.id === item)?.text} off ${t.text}.`, t, today);
}
export function untick(t: Todo, today: string) {
	void make({ do: 'untick', id: t.id }, today, `Untick ${t.text}`);
	said(`Unticked all of ${t.text}.`, t, today);
}
/** Put away for next time. Used, it was done: that stays on today, ticked, and in History. */
export function stow(t: Todo, today: string) {
	const done = t.doneOn || t.items.some((i) => i.done) ? crypto.randomUUID() : undefined;
	void make({ do: 'stow', id: t.id, ...(done ? { done } : {}) }, today, `Keep ${t.text} for next time`);
	said(`${done ? `Done: ${t.text}. The list waits` : `Put ${t.text} away. It waits`} for next time under Later, with nothing ticked.`, t, today, done);
}

/** The habit box's days for a repeat; a day of the month is once a month there. */
const daysOf = (r: Repeat | null) => (!r || r.kind === 'year' ? { kind: 'every' as const, every: 1 } : r.kind === 'month' ? { kind: 'times' as const, times: 1, period: 'month' as const } : r);
type Started = { habit: string; name: string; undo: string };
/** Track it as a habit instead, with a streak. `from`: the to-do it was, which goes. Needs the server, so false offline. */
export async function toHabit(r: Pick<SaidTodo, 'text' | 'time' | 'repeat'>, today: string, from?: Todo): Promise<boolean> {
	const said = { ...readHabit(r.text, units()), name: r.text, days: daysOf(r.repeat), time: r.time, more: [], part: null, stop: false, track: false, areaId: null };
	const a = await runAction<{ started: Started }>('/?/start', { said: JSON.stringify(said) });
	if (!a.ok || !a.data) {
		showError(a.error ?? 'Not made a habit: the app couldn’t be reached.');
		return false;
	}
	const { name, undo } = a.data.started;
	const back = undoWith('/?/unstart', { undo });
	const words = `${name} is a habit now. It counts in your day and keeps a streak.`;
	if (!from) {
		await refreshAll();
		showToast(words, back);
		return true;
	}
	await make({ do: 'drop', id: from.id }, today, `${name} is a habit now`);
	const put: Change = { do: 'put', todo: from };
	showToast(words, keptAs(async () => (await back()) === true && make(put, today, 'Undo'), ...back.replay, { action: URL, fields: { change: JSON.stringify(put), on: today } }));
	return true;
}
