// A new board from a page, against /api/packs and /api/stats as they answer: a template from a pack you haven't taken
// takes the pack in first; when the board then doesn't come, the pack goes back, or the answer says why it stays. Its
// Undo takes the board away, then the pack, and gives the board as it was, for the way back when it changed since.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addBoard, putBoardBack, sameBoard, unaddBoard } from './client';

type Reply = { status?: number; body?: unknown } | 'offline';
/** The answers each address gives, in turn, and what was sent. */
let replies: Record<string, Reply[]>;
let sent: { url: string; body: Record<string, unknown> }[];

beforeEach(() => {
	replies = { '/api/packs': [], '/api/stats': [] };
	sent = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: { body: string }) => {
			sent.push({ url, body: JSON.parse(init.body) });
			const r = replies[url].shift();
			if (!r) throw new Error(`Nothing more expected at ${url}`);
			if (r === 'offline') throw new TypeError('Failed to fetch');
			return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
		})
	);
});

const gym = { id: 'gym-board', name: 'Gym', pack: { id: 'gym', name: 'Gym' } };
const undo = { before: 'b', after: 'a' };
const ops = () => sent.map((s) => `${s.url} ${s.body.op}`);

describe('adding a board', () => {
	it('makes an empty board by its name, with no pack', async () => {
		replies['/api/stats'].push({ body: { ok: true, id: 'b1' } });
		expect(await addBoard(null, 'Mornings')).toEqual({ ok: true, id: 'b1', pack: null });
		expect(sent[0].body).toEqual({ op: 'board.add', template: null, name: 'Mornings' });
	});
	it('takes the pack in first, then makes the board from its template, keeping the pack’s Undo', async () => {
		replies['/api/packs'].push({ body: { undo } });
		replies['/api/stats'].push({ body: { ok: true, id: 'b2' } });
		expect(await addBoard(gym, 'Gym')).toEqual({ ok: true, id: 'b2', pack: { id: 'gym', name: 'Gym', undo } });
		expect(ops()).toEqual(['/api/packs take', '/api/stats board.add']);
	});
	it('makes no board when the pack can’t be taken, and says why', async () => {
		replies['/api/packs'].push({ status: 400, body: { error: 'There is no room for this pack.' } });
		expect(await addBoard(gym, 'Gym')).toEqual({ ok: false, error: 'Didn’t add the board “Gym”. There is no room for this pack.', took: false, packStays: null });
		expect(ops()).toEqual(['/api/packs take']);
	});
	it('puts the pack back when the board doesn’t come', async () => {
		replies['/api/packs'].push({ body: { undo } }, { body: { ok: true } });
		replies['/api/stats'].push({ status: 400, body: { message: 'At most 20 boards' } });
		expect(await addBoard(gym, 'Gym')).toEqual({ ok: false, error: 'Didn’t add the board “Gym”. At most 20 boards', took: true, packStays: null });
		expect(ops()).toEqual(['/api/packs take', '/api/stats board.add', '/api/packs undo']);
		expect(sent[2].body.undo).toEqual(undo);
	});
	it('says the pack stays, and why, when it can’t go back either', async () => {
		replies['/api/packs'].push({ body: { undo } }, 'offline');
		replies['/api/stats'].push('offline');
		const r = await addBoard(gym, 'Gym');
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.took).toBe(true);
		expect(r.error).toMatch(/^Didn’t add the board “Gym”\. That didn’t reach ittracks/);
		expect(r.packStays).toMatch(/^The Gym pack stays\. That didn’t reach ittracks/);
	});
});

describe('the Undo of a new board', () => {
	const board = { id: 'b2', name: 'Gym', range: '30d', cards: [{ id: 'c1' }] };
	const gone = { board, index: 3, open: false };
	const pack = { id: 'gym', name: 'Gym', undo };
	it('takes the board away, then the pack, and gives the board as it was', async () => {
		replies['/api/stats'].push({ body: { ok: true, gone } });
		replies['/api/packs'].push({ body: { ok: true } });
		expect(await unaddBoard('b2', pack)).toEqual({ ok: true, gone, packBack: true, packStays: null });
		expect(ops()).toEqual(['/api/stats board.delete', '/api/packs undo']);
	});
	it('takes the board away and says why the pack stays when it can’t go back', async () => {
		replies['/api/stats'].push({ body: { ok: true, gone } });
		replies['/api/packs'].push({ status: 409, body: { error: 'Your units, groupings, measures or Task types changed since, so they are left as they are.' } });
		expect(await unaddBoard('b2', pack)).toEqual({ ok: true, gone, packBack: false, packStays: 'The Gym pack stays. Your units, groupings, measures or Task types changed since, so they are left as they are.' });
	});
	it('undoes nothing when the board can’t be taken away, the pack included', async () => {
		replies['/api/stats'].push('offline');
		expect(await unaddBoard('b2', pack)).toEqual({ ok: false, error: 'That didn’t reach ittracks, so nothing changed. Try it again in a moment.' });
		expect(ops()).toEqual(['/api/stats board.delete']);
	});
	it('a board changed since it was added is not the same board', () => {
		expect(sameBoard(board, { cards: [{ id: 'c1' }], range: '30d', name: 'Gym', id: 'b2' })).toBe(true);
		expect(sameBoard(board, { ...board, cards: [...board.cards, { id: 'c2' }] })).toBe(false);
		expect(sameBoard(board, null)).toBe(false);
	});
	it('puts a changed board back in its place, the pack it brought first when that went too', async () => {
		replies['/api/packs'].push({ body: { undo } });
		replies['/api/stats'].push({ body: { ok: true } });
		expect(await putBoardBack(gone, 'gym')).toBe(true);
		expect(ops()).toEqual(['/api/packs take', '/api/stats board.restore']);
		expect(sent[1].body).toEqual({ op: 'board.restore', ...gone });
		// The pack can't come back: the board waits for it, and the band says why.
		replies['/api/packs'].push({ status: 400, body: { error: 'There is no room for this pack.' } });
		expect(await putBoardBack(gone, 'gym')).toBe('There is no room for this pack.');
		replies['/api/stats'].push({ status: 400, body: { message: 'At most 20 boards' } });
		expect(await putBoardBack(gone, null)).toBe('At most 20 boards');
	});
});
