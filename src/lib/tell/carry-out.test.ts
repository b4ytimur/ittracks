// A sentence said to the held +: done, it is one line in the band with one Undo; what has to be read or answered opens the panel.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { band } from '#lib/toast.svelte.ts';
import { carryOut, savedWords, stays, toEdit } from './carry-out';
import { Talk, type Answered } from './talk.svelte';
import type { Row, Saved, Told } from './tell';

afterEach(() => {
	band.entries = [];
	vi.unstubAllGlobals();
});
const saved = (...rows: Row[]): Saved => ({ id: 's1', rows, undone: false });
const told = (o: Partial<Told> = {}): Told => ({ talk: 't1', saved: null, cards: [], answer: '', trouble: null, ...o });
const WATER = { name: 'Water', what: '2 of 8 glasses' };
const card = { id: 'c', title: 'Add Journal?', lines: [], yes: 'Add it', state: 'open' as const };

function saying(...answers: (Told | Answered<never>)[]) {
	const sent: Record<string, unknown>[] = [];
	let opened = 0;
	const talk = new Talk({ send: async (b) => (sent.push(b as never), (([a]) => ('talk' in a ? { ok: true, body: a } : a))(answers.splice(0, 1)) as never), changed: () => {}, newId: () => `id${sent.length}` });
	return { talk, sent, opened: () => opened, say: (w: string) => carryOut(talk, w, () => opened++) };
}

describe('what was said to the held +', () => {
	it('is one line with what was saved, which unfolds to the words and each thing', async () => {
		const s = saying(told({ saved: saved(WATER, { name: 'Read', what: '12 pages', was: '10 pages' }), answer: 'I took pages.' }));
		await s.say('two glasses and twelve pages');
		expect(band.entries[0]).toMatchObject({ text: 'Saved: Water, 2 of 8 glasses; Read, 12 pages, was 10 pages. I took pages.', whole: { said: 'two glasses and twelve pages', parts: ['Water, 2 of 8 glasses', 'Read, 12 pages, was 10 pages'] } });
		expect([s.opened(), s.talk.turns.length, s.talk.used]).toEqual([0, 0, false]);
	});
	it('names more than two things only, each once', () => {
		expect(savedWords(saved(WATER, WATER, { name: 'Read', what: '12 pages' })).text).toBe('Saved 3 things: Water, Read.');
	});
	it('is taken back with one Undo, also after a reload', async () => {
		const s = saying(told({ saved: saved(WATER) }));
		await s.say('two glasses');
		const body = { op: 'undo', talk: 't1', what: 's1' };
		expect(band.entries[0].replay).toMatchObject([{ api: '/api/tell', body }]);
		const fetched = vi.fn(async (_: string, _o: RequestInit) => Response.json({ saved: { ...saved(WATER), undone: true, kept: ['The note was changed since.'] } }));
		vi.stubGlobal('fetch', fetched);
		expect(await band.entries[0].undo!()).toBe(true);
		expect(JSON.parse(fetched.mock.calls[0][1].body as string)).toEqual(body);
		expect(band.entries[0].text).toBe('The note was changed since.');
	});
	it.each([
		['an answer', told({ answer: '49 km.' })],
		['a card beside what was saved', told({ saved: saved(WATER), cards: [card] })],
		['trouble', told({ saved: saved(WATER), trouble: 'It took too long.' })]
	])('opens the panel for %s', async (_, t) => {
		const s = saying(t);
		await s.say('x');
		expect([s.opened(), s.talk.turns.length, band.entries.length]).toEqual([1, 1, 0]);
	});
	it('stands in the panel’s box, after what was being written there, when nothing came of it', async () => {
		const s = saying({ ok: false, why: 'No key.' });
		s.talk.text = 'half a sen';
		await s.say('two glasses');
		expect([s.opened(), s.talk.text, s.talk.problem]).toEqual([1, 'half a sen\ntwo glasses', 'No key.']);
		stays(s.talk, '', () => {}, 'broken off', 'The phone closed the microphone.');
		expect([s.talk.text, s.talk.problem]).toEqual(['broken off', 'The phone closed the microphone.']);
	});
	it('leaves what was being written in the panel alone, and goes on in the same conversation', async () => {
		const s = saying(told({ saved: saved(WATER) }), told({ saved: saved(WATER) }));
		s.talk.text = 'half a sen';
		await s.say('two glasses');
		expect(s.talk.text).toBe('half a sen');
		await s.say('no, three');
		expect(s.sent.map((b) => b.talk)).toEqual([null, 't1']);
	});
});

describe('words to be put right first', () => {
	/** What was said by the time of letting go, and the rest of it once it is known. */
	const editing = (words: string, draft = '') => {
		const s = saying();
		s.talk.text = draft;
		let all = (_: { words: string; why: string }) => {};
		const over = toEdit(s.talk, words, new Promise((ok) => (all = ok)), () => s.sent.push({ panel: s.talk.text }));
		return { ...s, over: (w: string, why = '') => (all({ words: w, why }), over) };
	};
	it('stand in the box at once, after what was in it, and the last of them come after', async () => {
		const s = editing('Two glasses of', 'half a sen');
		expect(s.sent).toEqual([{ panel: 'half a sen\nTwo glasses of' }]);
		await s.over('Two glasses of water.');
		expect([s.talk.text, s.talk.problem]).toEqual(['half a sen\nTwo glasses of water.', '']);
	});
	it('stay as somebody has changed them meanwhile', async () => {
		const s = editing('Two glasses of');
		s.talk.text = 'Three glasses of milk';
		await s.over('Two glasses of water.');
		expect(s.talk.text).toBe('Three glasses of milk');
		const t = editing('Two glasses of');
		t.talk.text += ' and my vitamins';
		await t.over('Two glasses of water.');
		expect(t.talk.text).toBe('Two glasses of water. and my vitamins');
	});
	it('come where there were none yet, and it says why where none come or it broke off', async () => {
		const s = editing('');
		await s.over('Vitamins.');
		expect([s.talk.text, s.talk.problem]).toEqual(['Vitamins.', '']);
		const t = editing('');
		await t.over('');
		expect(t.talk.problem).toContain('No words came through');
		const u = editing('Two');
		await u.over('Two', 'ittracks can’t be reached.');
		expect([u.talk.text, u.talk.problem]).toEqual(['Two', 'ittracks can’t be reached.']);
	});
});
