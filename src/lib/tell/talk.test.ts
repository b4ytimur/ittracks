// What the panel keeps of a conversation: the words come back when nothing came of them, a sentence sent again is the
// same one, a card stays where it was asked for, and closing the panel clears what is over and nothing else.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import AddHere, { type CanAdd } from '#lib/ui/AddHere.svelte';
import { PHONE_SCREEN } from '#lib/wide.ts';
import { LOST, Talk, toldWords, type Answered } from './talk.svelte';
import type { Card, Told } from './tell';
import Tell from './Tell.svelte';

const told = (o: Partial<Told> = {}): Told => ({ talk: 't1', saved: null, cards: [], answer: '', trouble: null, ...o });
const card = (id: string, o: Partial<Card> = {}): Card => ({ id, title: `Change ${id}?`, lines: [{ name: 'Goal', was: '10', now: '15' }], yes: 'Change it', state: 'open', ...o });
const lost: Answered<never> = { ok: false, why: LOST, lost: true };

function talking(...answers: (Answered<unknown> | Told)[]) {
	const sent: Record<string, unknown>[] = [];
	const n = { changed: 0, id: 0 };
	const talk = new Talk({
		send: async (b) => {
			sent.push(b as Record<string, unknown>);
			const a = answers.shift()!;
			return ('talk' in a ? { ok: true, body: a } : a) as never;
		},
		changed: () => n.changed++,
		newId: () => `id${++n.id}`
	});
	const say = (text: string) => ((talk.text = text), talk.say());
	return { talk, sent, n, say };
}

describe('a conversation', () => {
	it('goes on in the same one, and the pages follow only what was stored', async () => {
		const { talk, sent, n, say } = talking(told({ saved: { id: 's1', rows: [{ name: 'Water', what: '2' }], undone: false } }), told({ answer: '49 km.' }));
		await say(' Two glasses ');
		expect(sent[0]).toEqual({ op: 'say', id: 'id1', talk: null, say: 'Two glasses' });
		expect([talk.text, n.changed]).toEqual(['', 1]);
		await say('How far?');
		expect(sent[1]).toMatchObject({ talk: 't1' });
		expect(n.changed).toBe(1);
		expect(talk.turns.map((t) => t.said)).toEqual(['Two glasses', 'How far?']);
	});
	it('puts the words back when no answer comes, and sends them again as the same sentence', async () => {
		const { talk, sent, say } = talking(lost, told({ answer: 'ok' }));
		expect(await say('Read 12 pages')).toBe(null);
		expect([talk.text, talk.problem, talk.turns.length]).toEqual(['Read 12 pages', LOST, 0]);
		await talk.say();
		expect(sent.map((s) => s.id)).toEqual(['id1', 'id1']);
		expect(talk.problem).toBe('');
	});
	it('sends other words, or words the server did answer, as a new sentence', async () => {
		const { talk, sent, say } = talking(lost, told({ trouble: 'Your server can’t reach Anthropic.' }), told({ answer: 'ok' }));
		await say('one');
		await say('two');
		expect([talk.text, talk.problem]).toEqual(['two', 'Your server can’t reach Anthropic.']);
		await talk.say();
		expect(sent.map((s) => s.id)).toEqual(['id1', 'id2', 'id3']);
	});
	it('keeps what was saved on the screen when the rest of it went wrong', async () => {
		const { talk, say } = talking(told({ saved: { id: 's1', rows: [{ name: 'Water', what: '2' }], undone: false }, trouble: 'It took too long.' }));
		await say('a lot');
		expect(talk.turns).toHaveLength(1);
		expect(talk.text).toBe('');
	});
	it('leaves an open card under its own sentence, and takes it away once another has its place', async () => {
		const { talk, say } = talking(told({ cards: [card('a')] }), told({ cards: [card('a'), card('b')] }), told({ cards: [card('b')], answer: 'Fine.' }));
		await say('one');
		await say('two');
		expect(talk.turns.map((t) => t.told!.cards.map((c) => c.id))).toEqual([['a'], ['b']]);
		await say('three');
		expect(talk.turns.map((t) => t.told!.cards.map((c) => c.id))).toEqual([[], ['b'], []]);
	});
	it('says on the card what came of a press, also when nothing did', async () => {
		const { talk, sent, n, say } = talking(told({ cards: [card('a')] }), lost, { ok: true, body: { card: card('a', { state: 'yes' }) } }, { ok: true, body: { card: card('a', { state: 'undone' }) } });
		const turn = (await say('one'))!;
		const now = () => talk.turns[0].told!.cards[0];
		await talk.decide(turn, now(), true);
		expect(now()).toMatchObject({ state: 'open', note: 'ittracks can’t be reached. Try again.' });
		await talk.decide(turn, now(), true);
		expect([now().state, now().note, n.changed]).toEqual(['yes', undefined, 1]);
		await talk.undo(turn, now());
		expect([now().state, n.changed]).toEqual(['undone', 2]);
		expect(sent.slice(1).map((s) => s.op)).toEqual(['card', 'card', 'undo']);
	});
	it('forgets what is over once the panel closes, and keeps what isn’t', async () => {
		const { talk, say } = talking(told({ answer: 'ok' }), told({ cards: [card('a')] }), told({ cards: [card('a')], answer: 'ok' }));
		await say('one');
		talk.text = 'half a sen';
		talk.rest();
		expect([talk.turns.length, talk.text, talk.used]).toEqual([0, 'half a sen', false]);
		await say('two');
		await say('three');
		talk.rest();
		expect(talk.turns.map((t) => t.said)).toEqual(['two']);
		const reading = say('four');
		talk.rest();
		expect(talk.turns.map((t) => t.said)).toEqual(['two', 'four']);
		await reading.catch(() => {});
	});
	it('is one line for a screen reader', () => {
		expect(toldWords(told({ saved: { id: 's', rows: [{ name: 'Water', what: '2 of 8 glasses' }], undone: false }, cards: [card('Read')], answer: 'And a card.' }))).toBe('Saved: Water, 2 of 8 glasses. Change Read? And a card.');
	});
});

describe('the panel of the +', () => {
	const can: CanAdd = { today: '2026-11-27', dayStart: '00:00', todos: true, reminds: true, past: true, note: true, tell: true, talk: false };
	const html = (o: Partial<CanAdd>) => render(AddHere, { props: { can: { ...can, ...o }, offer: {}, tell: talking().talk } }).body.replace(/<!--.*?-->/g, '');
	it('has “Say anything” over the to-do where it is on, and no trace of it where it is off', () => {
		const b = html({});
		expect(b.indexOf('aria-label="Say anything"')).toBeGreaterThan(0);
		expect(b.indexOf('aria-label="Say anything"')).toBeLessThan(b.indexOf('aria-label="Add a to-do"'));
		expect(html({ tell: false })).not.toMatch(/say anything/i);
	});
	it('shows what the app saved apart from what the assistant says, as words and never as markup', async () => {
		const { talk, say } = talking(told({ saved: { id: 's', rows: [{ name: 'Water', what: '2' }], undone: false }, cards: [card('Read')], answer: '<b>Hi</b>' }));
		await say('x');
		const b = render(Tell, { props: { open: true, talk }, context: new Map([[PHONE_SCREEN, { current: true }]]) }).body.replace(/<!--.*?-->/g, '');
		expect(b).toContain('“x”');
		expect(b).toMatch(/Saved.*Water.*Undo.*Change Read\?.*was 10.*Change it.*No.*&lt;b>Hi/s);
		expect(b).toContain('Say something else');
	});
});
