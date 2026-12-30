// A sentence said to the held +: done, it is one line in the band with one Undo; what has to be read or answered opens the panel.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { band } from '#lib/toast.svelte.ts';
import { carryOut, savedWords } from './carry-out';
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
	it('says why nothing came of it, and leaves the panel as it was', async () => {
		const s = saying({ ok: false, why: 'No key.' }, { ok: false, why: 'Lost.', lost: true }, told({ saved: saved(WATER) }));
		s.talk.text = 'half a sen';
		expect(await s.say('two glasses')).toBe('No key.');
		expect([s.opened(), s.talk.text, s.talk.problem, s.talk.used]).toEqual([0, 'half a sen', '', false]);
		// Sent again after its answer got lost, it is the same sentence, so it is never done twice.
		expect(await s.say('two glasses')).toBe('Lost.');
		expect(await s.say('two glasses')).toBeUndefined();
		expect([s.sent[1].id === s.sent[2].id, s.sent[0].id === s.sent[1].id]).toEqual([true, false]);
	});
	it('waits for a sentence of the panel that is still being read', async () => {
		let answer = (_: Answered<never>) => {};
		const talk = new Talk({ send: () => new Promise((ok) => (answer = ok as never)), changed: () => {}, newId: () => 'a' });
		talk.text = 'first';
		const first = talk.say();
		expect(await carryOut(talk, 'second', () => {})).toContain('still being read');
		answer({ ok: true, body: told({ saved: saved(WATER) }) as never });
		await first;
		expect(talk.turns.map((t) => t.said)).toEqual(['first']);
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
