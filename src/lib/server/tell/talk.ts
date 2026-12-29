// A conversation with "Say anything": a sentence goes in, and out come what was saved, what waits for a Yes, and the
// answer. The sentence is read by a brain (brain.ts), and every call it makes goes through the gate (gate.ts).
// Conversations are kept here for a while and nowhere else, so that "no, ninety" and the answer to a question have
// something to go by. A server started again has forgotten them; what was saved is saved.
import { randomUUID } from 'node:crypto';
import { ActionError, type Actor } from '../core/actor';
import { describeFor, today as todayPlan } from '../core/read';
import { todayFor } from '../core/log';
import { privateHabitIds } from '../core/private';
import { timeIn } from '../today';
import { getSettings } from '../settings';
import { weekday } from '#lib/engine/dates.ts';
import type { Card, Saved, Told } from '#lib/tell/tell.ts';
import { BrainError, TROUBLE, type Brain, type Call, type Mind, type Result } from './brain';
import { Memory, pass, takeBack, type TouchedDay, type Undo, type Waiting } from './gate';
import { readDays, savedRows } from './log-words';
import { RULES } from './rules';
import { toolsFor } from './tools';

/** So many times it may go back to the tools for one sentence. */
const STEPS = 10;
/** So long one sentence may take. */
const TIME_MS = 90_000;
/** A conversation nobody goes on with is forgotten after this. */
const KEEP_MS = 15 * 60_000;
/** What one tool may answer: a year of logs would cost more than any answer is worth. */
const RESULT_MAX = 60_000;

interface Talk {
	id: string;
	accountId: string;
	mind: Mind | null;
	memory: Memory;
	/** When it was last used. */
	at: number;
	saved: Map<string, { shown: Saved; undo: Undo[] }>;
	cards: Map<string, { shown: Card; waiting: Waiting; undo: Undo[] }>;
	/** What happened on the screen since the last sentence, for the next one. */
	since: string[];
}

const talks = new Map<string, Talk>();
/** The sentences being answered or just answered, by their id: one sent again gets the same answer. */
const asked = new Map<string, { at: number; accountId: string; told: Promise<Told> }>();
const busy = new Set<string>();
/** What a sentence saved can be taken back for as long as the band keeps its line, after its conversation too. */
const UNDO_MS = 24 * 60 * 60_000;
const savedBy = new Map<string, { at: number; accountId: string; it: { shown: Saved; undo: Undo[] } }>();

function forget(now = Date.now()) {
	for (const [k, t] of talks) if (now - t.at > KEEP_MS && !busy.has(t.accountId)) talks.delete(k);
	for (const [k, a] of asked) if (now - a.at > KEEP_MS) asked.delete(k);
	for (const [k, s] of savedBy) if (now - s.at > UNDO_MS) savedBy.delete(k);
}

function talkOf(accountId: string, id: string | null | undefined): Talk {
	const there = id ? talks.get(id) : undefined;
	if (there?.accountId === accountId) return there;
	const t: Talk = { id: randomUUID(), accountId, mind: null, memory: new Memory(), at: Date.now(), saved: new Map(), cards: new Map(), since: [] };
	talks.set(t.id, t);
	return t;
}

/**
 * Who the assistant acts as: the person, but without their private habits, which it is never told of. Its scopes are named
 * one by one, so a new one isn't its by itself.
 */
export function assistantFor(actor: Actor): Actor {
	return { ...actor, scopes: new Set(['read', 'log', 'notes', 'edit']), hidden: privateHabitIds(actor.accountId), quiet: false, unshown: privateHabitIds(actor.accountId) };
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** What it has to know besides the sentence. The first time in a conversation, everything there is, by name. */
function heard(actor: Actor, talk: Talk, say: string): string {
	const today = todayFor(actor);
	const zone = actor.tz ?? getSettings(actor.accountId).timeZone;
	const now = `It is ${timeIn(zone)}; the day in the app is ${WEEKDAYS[weekday(today)]}, ${today}.`;
	const open = [...talk.cards.values()].filter((c) => c.shown.state === 'open').map((c) => `Still on the screen, not answered: “${c.shown.title}”.`);
	const parts = talk.mind
		? [now, ...talk.since, ...open]
		: [now, `Everything there is, in short:\n${JSON.stringify(describeFor(actor, { compact: true }))}`, `Today:\n${JSON.stringify(todayPlan(actor))}`, ...open];
	return `${parts.join('\n\n')}\n\nThey say:\n${say}`;
}

const CARD = 'Nothing is saved yet. A card with exactly this is on the screen now, with Yes and No, and only the person can press it. Don’t say it is done.';

/** One sentence, answered. Whatever goes wrong, it says what was saved until then. */
async function answer(actor: Actor, brain: Brain, talk: Talk, say: string): Promise<Told> {
	const kept: { undo: Undo[]; days: TouchedDay[]; rows: Saved['rows'] } = { undo: [], days: [], rows: [] };
	const keys = new Set<string>();
	const cards: string[] = [];

	const call = (c: Call): Result => {
		try {
			const r = pass(actor, c.name, c.input, talk.memory, keys);
			if (r.kind === 'read') return { id: c.id, text: textOf(r.result) };
			if (r.kind === 'card') {
				// A later card about the same thing takes the place of one an earlier sentence asked for.
				for (const [id, old] of talk.cards) if (old.shown.state === 'open' && !cards.includes(id) && old.waiting.keys.some((k) => r.waiting.keys.includes(k))) talk.cards.delete(id);
				const id = randomUUID();
				cards.push(id);
				talk.cards.set(id, { shown: { id, ...r.waiting.card, state: 'open' }, waiting: r.waiting, undo: [] });
				return { id: c.id, text: textOf({ saved: false, note: CARD, card: r.waiting.card, ...(r.result as object) }) };
			}
			kept.undo.push(...r.done.undo);
			kept.days.push(...r.done.days);
			kept.rows.push(...r.done.rows);
			return { id: c.id, text: textOf({ saved: true, ...(r.done.result as object) }) };
		} catch (e) {
			if (e instanceof ActionError) return { id: c.id, failed: true, text: textOf({ error: e.message, ...(e.details ? { details: e.details } : {}) }) };
			console.error('a call from “Say anything” failed', e);
			return { id: c.id, failed: true, text: textOf({ error: 'Something went wrong on the server. Nothing was saved by this call.' }) };
		}
	};

	let text = '';
	let trouble: string | null = null;
	try {
		const signal = AbortSignal.timeout(TIME_MS);
		const words = heard(actor, talk, say);
		talk.mind ??= brain.start(RULES, toolsFor(actor));
		talk.since = [];
		let step = await talk.mind.hear(words, signal);
		for (let n = 0; step.calls.length; n++) {
			// The calls are answered even past the last step, so the conversation can go on.
			const results = step.calls.map(call);
			if (n >= STEPS) throw new BrainError('long');
			step = await talk.mind.results(results, signal);
		}
		// “OK”: it has nothing to add to what the app says was saved.
		text = /^ok[.!]?$/i.test(step.text) ? '' : step.text;
	} catch (e) {
		if (!(e instanceof BrainError)) console.error('“Say anything” failed', e);
		trouble = e instanceof BrainError ? e.message : TROUBLE.other;
		// What it had in mind ends in the middle of something: the next sentence starts it afresh, and is told how things are.
		talk.mind = null;
	}

	const rows = [...dayRows(actor, kept.days), ...kept.rows];
	const saved = rows.length ? { id: randomUUID(), rows, undone: false } : null;
	if (saved) {
		const it = { shown: saved, undo: kept.undo };
		talk.saved.set(saved.id, it);
		savedBy.set(saved.id, { at: Date.now(), accountId: actor.accountId, it });
	}
	talk.at = Date.now();
	const open = [...talk.cards.values()].filter((c) => cards.includes(c.shown.id) || c.shown.state === 'open').map((c) => c.shown);
	return { talk: talk.id, saved, cards: open, answer: text || (trouble || saved || cards.length ? '' : 'Nothing was saved.'), trouble };
}

const textOf = (o: unknown) => {
	const s = typeof o === 'string' ? o : JSON.stringify(o);
	return s.length > RESULT_MAX ? `${s.slice(0, RESULT_MAX)}… (cut off here: ask for less, such as fewer days or habits)` : s;
};

/** The days a sentence touched as they are stored now, each beside how it was before the sentence. */
function dayRows(actor: Actor, days: TouchedDay[]): Saved['rows'] {
	const first = new Map<string, TouchedDay>();
	const replaced = new Set<string>();
	for (const d of days) {
		if (!first.has(d.key)) first.set(d.key, d);
		if (d.replaced) replaced.add(d.key);
	}
	const now = readDays(actor, [...first.values()]);
	const today = todayFor(actor);
	return [...first.values()].flatMap((d) => savedRows(d.before, now.get(d.key)!, d.date, today, replaced.has(d.key)));
}

/** Say something, in conversation `talk` or a new one. `id` names the sentence: sent twice, it is heard once. */
export function tell(who: Actor, brain: Brain, input: { id: string; talk?: string | null; say: string }): Promise<Told> {
	forget();
	const key = `${who.accountId}:${input.id}`;
	const before = asked.get(key);
	if (before) return before.told;
	if (busy.has(who.accountId)) throw new ActionError('conflict', 'It is still busy with what you said before. One moment.');
	busy.add(who.accountId);
	const told = answer(assistantFor(who), brain, talkOf(who.accountId, input.talk), input.say).finally(() => busy.delete(who.accountId));
	asked.set(key, { at: Date.now(), accountId: who.accountId, told });
	return told;
}

function find<T>(who: Actor, talk: string, of: (t: Talk) => T | undefined): { talk: Talk; it: T } {
	const t = talks.get(talk);
	const it = t?.accountId === who.accountId ? of(t) : undefined;
	if (!t || !it) throw new ActionError('not_found', 'This is from too long ago to answer here. Say it again.');
	t.at = Date.now();
	return { talk: t, it };
}

/** Yes or No on a card. A Yes saves it only if it still does exactly what the card says; if not, the card says what it would do now. */
export function decide(who: Actor, input: { talk: string; card: string; yes: boolean }): Card {
	const { talk, it } = find(who, input.talk, (t) => t.cards.get(input.card));
	const card = it.shown;
	// Pressed twice, or on two screens: it stays as the first one said.
	if (card.state !== 'open') return card;
	delete card.note;
	if (!input.yes) card.state = 'no';
	else
		try {
			const r = it.waiting.agree();
			if ('done' in r) {
				card.state = 'yes';
				it.undo = r.done.undo;
			} else if (r.stale) Object.assign(card, r.stale, { note: 'Something changed since, so look again.' });
			else Object.assign(card, { state: 'no', note: 'It already is so.' });
		} catch (e) {
			if (!(e instanceof ActionError)) throw e;
			Object.assign(card, { state: 'no', note: e.message });
		}
	if (card.state !== 'open') talk.since.push(`“${card.title}”: they pressed ${input.yes ? 'Yes' : 'No'}${card.state === 'yes' ? ', and it is saved' : ', so nothing changed'}.`);
	return card;
}

/** Take back what a sentence saved, or a card that was agreed to. */
export function undo(who: Actor, input: { talk: string; what: string }): { saved: Saved } | { card: Card } {
	const actor = assistantFor(who);
	const old = savedBy.get(input.what);
	const { talk, it } =
		!talks.has(input.talk) && old?.accountId === who.accountId
			? { talk: null, it: old.it }
			: find<{ shown: Saved | Card; undo: Undo[] }>(who, input.talk, (t) => t.saved.get(input.what) ?? t.cards.get(input.what));
	const s = it.shown;
	if ('rows' in s) {
		if (!s.undone) {
			const kept = takeBack(actor, it.undo);
			Object.assign(s, { undone: true }, kept.length ? { kept } : {});
			talk?.since.push(`They took back what was saved: ${s.rows.map((r) => `${r.name}: ${r.what}`).join('; ')}.`);
		}
		return { saved: s };
	}
	if (s.state === 'yes') {
		const kept = takeBack(actor, it.undo);
		s.state = 'undone';
		if (kept.length) s.note = kept.join(' ');
		talk?.since.push(`They took back “${s.title}”.`);
	}
	return { card: s };
}

/** For tests: as if the server had just started. */
export function forgetAll() {
	talks.clear();
	asked.clear();
	busy.clear();
	savedBy.clear();
}
