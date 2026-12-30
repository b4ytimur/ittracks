// Quick-log links that carry a value, for Shortcuts, Siri, NFC tags, QR codes and widgets:
//   /q/<habit>?key=itk_…&value=250            add 250 to the habit's one number
//   /q/<habit>?key=itk_…&field=Minutes&value=20
//   /q/<habit>?key=itk_…                      done (copies the last log when it has Tasks)
//   /q/<habit>?key=itk_…&time=20:00           one time of a habit done several times a day
//   /q/<break habit>?key=itk_…                a slip (value = how many), or &craving=1
// With &id=… (any text, new for each log) the same link sent again counts once.
// The same link works signed in without a key. A key needs the "log" access and, if it is
// limited to some habits, the habit has to be one of them.
import type { Level } from '#lib/engine/streak.ts';
import { momentsText } from '#lib/engine/moments.ts';
import { isTracker } from '#lib/engine/scoring.ts';
import { onceAsked } from '../ops';
import { ActionError, requireScope, type Actor } from './actor';
import { findHabit } from './day';
import { addSlip, doneTime, logDone, logValue, resistCraving, type DoneHow, type LogResult } from './log';

export interface QuickParams {
	value: string | null;
	/** A value was asked for and left empty (a Shortcut's Ask for Input). */
	empty?: boolean;
	field: string | null;
	task: string | null;
	mode: 'add' | 'set' | null;
	how: DoneHow | null;
	level: Level | null;
	date: string | null;
	/** Which time of a habit done several times a day: "20:00", "any" or "all". */
	time: string | null;
	extra: boolean;
	craving: boolean;
	/** What the caller calls this one log, so that sending it again counts once. */
	id: string | null;
}

/** One of these words, or nothing said. Any other is refused: left out, the link would log something else. */
const one = <T extends string>(name: string, v: string | null, allowed: readonly T[]): T | null => {
	if (!v) return null;
	if (!(allowed as readonly string[]).includes(v)) throw new ActionError('invalid', `“${v.slice(0, 40)}” is no ${name}. Use ${allowed.join(', ')}. Nothing was logged.`);
	return v as T;
};

const timeOfDay = (v: string | null): string | null => {
	if (!v) return null;
	if (!doneTime.safeParse(v).success) throw new ActionError('invalid', `“${v.slice(0, 40)}” is no time. Use one like 20:00, any or all. Nothing was logged.`);
	return v;
};

/** What a posted body can say; a word that isn't one of them is refused (quickBody). */
const WORDS = ['value', 'v', 'field', 'task', 'mode', 'how', 'go', 'level', 'date', 'time', 'extra', 'craving', 'id', 'reply', 'key'];
export function quickBody(body: Record<string, string>) {
	const odd = Object.keys(body).find((k) => !WORDS.includes(k));
	if (odd !== undefined) throw new ActionError('invalid', `“${odd.slice(0, 40)}” is nothing a quick log takes, so nothing was logged. It takes ${WORDS.filter((w) => w !== 'v' && w !== 'key').join(', ')}.`);
}

/** Read a link's options from its query string, or a posted form or JSON body. */
export function quickParams(get: (k: string) => string | null): QuickParams {
	const flag = (k: string) => ['1', 'true', 'yes'].includes((get(k) ?? '').toLowerCase());
	const value = get('value') ?? get('v');
	return {
		value: value === null || value.trim() === '' ? null : value.trim().slice(0, 20000),
		empty: value !== null && value.trim() === '',
		field: get('field')?.slice(0, 200) || null,
		task: get('task')?.slice(0, 200) || null,
		mode: one('mode', get('mode'), ['add', 'set'] as const),
		how: one('how', get('how'), ['auto', 'targets', 'same', 'mark'] as const) ?? (flag('go') ? 'auto' : null),
		level: one('level', get('level'), ['minimum', 'target', 'stretch'] as const),
		date: get('date')?.slice(0, 10) || null,
		time: timeOfDay(get('time')),
		extra: flag('extra'),
		craving: flag('craving'),
		id: get('id')?.trim().slice(0, 200) || null
	};
}

/** Does the link log something, or (signed in, no value) just open the quick log screen? */
export const logsSomething = (p: QuickParams) => p.value !== null || p.how !== null || p.level !== null || p.craving;

export interface QuickOutcome {
	habit: string;
	/** One line to show or speak: "Drink water: 6 of 8 glasses". */
	message: string;
	/** A required field is still empty: the log screen should ask. */
	needsInput: boolean;
	occurrenceId: string | null;
	result: unknown;
}

/** "1 of 2 done, next 20:00". */
const timesLine = (times: NonNullable<LogResult['times']>) => momentsText(times.map((t) => ({ clock: t.time === 'any' ? null : t.time, done: t.done })), null);

const doneLine = (r: LogResult) =>
	r.status === 'done'
		? `${r.habit}: ${r.already ? 'already done' : 'done'}${r.progress ? ` (${r.progress})` : ''}`
		: r.missing?.length
			? `${r.habit}: fill in ${r.missing.join(', ')} in the app`
			: r.times
				? `${r.habit}: ${timesLine(r.times)}${r.already ? ' (nothing logged now)' : ''}`
				: `${r.habit}: ${r.progress ?? (r.status === 'none' ? 'not done' : r.status)}`;

/** The log of a link under the id it came with, if any: sent again, it says what the first one came to, and that it is counted. */
export function quickOnce(actor: Actor, habitRef: string, { id, ...p }: QuickParams, run: () => QuickOutcome): QuickOutcome & { repeated?: boolean } {
	const { result, repeated } = onceAsked(actor, id, ['q', findHabit(actor, habitRef).id, p], run);
	return repeated ? { ...result, message: result.needsInput ? result.message : `${result.message} · counted already`, repeated } : result;
}

export function quickLog(actor: Actor, habitRef: string, p: QuickParams): QuickOutcome {
	requireScope(actor, 'log');
	// Nothing to log, and never "done as last time".
	if (p.empty) throw new ActionError('invalid', 'Say how much: the value is empty, so nothing was logged.');
	const h = findHabit(actor, habitRef);
	if (h.direction === 'break') {
		if (p.craving) {
			const r = resistCraving(actor, { habit: h.id, date: p.date });
			return { habit: h.name, message: `${h.name}: craving resisted`, needsInput: false, occurrenceId: null, result: r };
		}
		const count = p.value === null ? 1 : Number(p.value);
		if (!Number.isInteger(count)) throw new ActionError('invalid', 'value must be a whole number of slips.');
		const r = addSlip(actor, { habit: h.id, date: p.date, count });
		return { habit: h.name, message: `${h.name}: ${count === 1 ? 'slip' : `${count} slips`} logged (${r.slipsThatDay} that day)`, needsInput: false, occurrenceId: null, result: r };
	}
	if (p.value !== null) {
		const r = logValue(actor, { habit: h.id, date: p.date, value: p.value, field: p.field, task: p.task, mode: p.mode ?? undefined, extra: p.extra });
		const line = r.progress ?? `${r.field.split(': ').pop()} ${r.value}${r.unit ? ` ${r.unit}` : ''}`;
		// A tracker keeps numbers and is never done or missed, so its reply says only what was kept.
		const done = r.status === 'done' && !isTracker(h);
		return { habit: h.name, message: `${h.name}: ${line}${done ? ' · done' : ''}`, needsInput: false, occurrenceId: r.occurrenceId, result: r };
	}
	const r = logDone(actor, { habit: h.id, date: p.date, how: p.how ?? 'auto', level: p.level, extra: p.extra, time: p.time });
	return { habit: h.name, message: doneLine(r), needsInput: !!r.missing?.length, occurrenceId: r.occurrenceId, result: r };
}

/**
 * The same link opened twice within a few seconds (a phone previewing it, then opening it)
 * logs once. Only for links followed with GET; a POST is always meant, unless it says its id (quickOnce).
 */
const recent = new Map<string, { at: number; out: QuickOutcome }>();
const REPEAT_MS = 15_000;
export function once(key: string, run: () => QuickOutcome): QuickOutcome & { repeated?: boolean } {
	const now = Date.now();
	for (const [k, v] of recent) if (now - v.at > REPEAT_MS) recent.delete(k);
	const hit = recent.get(key);
	if (hit) return { ...hit.out, repeated: true };
	const out = run();
	recent.set(key, { at: now, out });
	return out;
}
