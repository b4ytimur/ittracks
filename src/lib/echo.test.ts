import { describe, expect, it } from 'vitest';
import { canUndo, dropEntry, faceOf, followed, inSentence, keepable, oneStop, pushEntry, readFace, readKept, setHeld, undoShows, type Entry } from './echo';

const e = (id: number, o: Partial<Entry> = {}): Entry => ({ id, text: `change ${id}`, ...o });

describe('the band', () => {
	it('keeps the last ten, newest first', () => {
		const all = Array.from({ length: 12 }, (_, i) => e(i)).reduce(pushEntry, [] as Entry[]);
		expect(all.map((x) => x.id)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
	});
	it('offers no Undo while the row shows its own', () => {
		const one = [e(1, { undo: () => {} })];
		expect(canUndo(one[0])).toBe(true);
		expect(canUndo(setHeld(one, 1, true)[0])).toBe(false);
		expect(canUndo(setHeld(setHeld(one, 1, true), 1, false)[0])).toBe(true);
	});
	it('shows the way back of what its newest entry is about, and only that', () => {
		const about = e(1, { subject: 'a', undo: () => {} });
		expect(undoShows([about], 'a')).toBe(true);
		expect(undoShows([about], 'b')).toBe(false);
		expect(undoShows([], 'a')).toBe(false);
		// Held for the row, or with something newer on the line: the row keeps its own.
		expect(undoShows([e(1, { ...about, held: true })], 'a')).toBe(false);
		expect(undoShows([e(2), about], 'a')).toBe(false);
	});
	it('drops one and leaves the rest', () => {
		expect(dropEntry([e(2), e(1)], 2).map((x) => x.id)).toEqual([1]);
	});
});

// An identity is a sentence, so a line that quotes or names one would end it twice.
describe('one full stop', () => {
	it('drops the line’s stop after a quoted sentence that has its own', () => {
		expect(oneStop('Changed “I protect my focus.”.')).toBe('Changed “I protect my focus.”');
		expect(oneStop('Deleted “I run.”. Its habits stay.')).toBe('Deleted “I run.” Its habits stay.');
		expect(oneStop('Archived Read a page.. Its logs are kept.')).toBe('Archived Read a page. Its logs are kept.');
		expect(oneStop('Added “Am I a runner?”.')).toBe('Added “Am I a runner?”');
	});
	it('leaves a line with one stop, an ellipsis and numbers as they are', () => {
		for (const t of ['Changed “I run”.', 'Logged Read.', 'Wait...', 'Logged 2.5 km.', 'Renamed to “v1.2”.']) expect(oneStop(t)).toBe(t);
	});
	it('takes a name’s own stop off inside a sentence, but not an ellipsis', () => {
		expect(`Moved ${inSentence('I am someone who trains.')} to 2 of 4.`).toBe('Moved I am someone who trains to 2 of 4.');
		// Lines built outside EditableList (Habits' move, the Log's) clean every name they put mid-sentence.
		expect(oneStop(`Moved ${inSentence('I run.')} into ${inSentence('Fitness.')}, from today on.`)).toBe('Moved I run into Fitness, from today on.');
		expect(inSentence('Bench press')).toBe('Bench press');
		expect(inSentence('And then...')).toBe('And then...');
	});
});

describe('the band across a reload', () => {
	const step = { action: '/habits?/rename' as const, fields: { id: 'h1', name: 'Walk' } };
	it('keeps entries whose Undo is steps, with their words, and none that are errors', () => {
		const kept = keepable([
			e(3, { undo: () => {}, replay: [step], subject: 'o1', at: 5 }),
			e(2, { undo: () => {} }),
			e(1, { error: true, replay: [step] })
		]);
		expect(kept).toEqual([{ text: 'change 3', at: 5, replay: [step], subject: 'o1' }]);
	});
	it("keeps the line of a newer change whose Undo can't be steps, without one, so an older Undo never takes its place", () => {
		const kept = keepable([e(4, { text: 'Offline.' }), e(3, { undo: () => {}, at: 6 }), e(2, { undo: () => {}, replay: [step], at: 5 }), e(1, { undo: () => {}, at: 4 })]);
		expect(kept).toEqual([
			{ text: 'change 3', at: 6, replay: [] },
			{ text: 'change 2', at: 5, replay: [step] }
		]);
		const now = 7;
		const face = faceOf('a1', [e(3, { undo: () => {}, at: 6 }), e(2, { undo: () => {}, replay: [step], at: 5 })], 0);
		expect(readFace(JSON.stringify(face), 'a1', now)).toMatchObject({ text: 'change 3', undo: false, count: 2 });
	});
	it('keeps another way (Past days too) only when it is steps too', () => {
		const also = { label: 'Past days too', run: () => {}, replay: [step] };
		expect(keepable([e(1, { replay: [step], at: 1, also })])[0].also).toEqual({ label: 'Past days too', replay: [step] });
		expect(keepable([e(1, { replay: [step], at: 1, also: { label: 'Start clean', run: () => {} } })])[0].also).toBeUndefined();
	});
	it('reads back what is well formed and less than a day old', () => {
		const now = 1_000_000_000;
		const ok = { text: 'Renamed to “Walk”.', at: now - 1000, replay: [step] };
		expect(readKept([ok, { text: 'old', at: now - 25 * 3600_000, replay: [step] }, { text: 'no steps', at: now }, 'junk', null], now)).toEqual([ok]);
		expect(readKept('not a list', now)).toEqual([]);
	});
});

it('keeps each thing one sentence did, but not the words that were said', () => {
	const whole = { said: 'Two glasses and my vitamins', parts: ['Water: 2 of 8', 'Vitamins: Done'] };
	const kept = keepable([{ id: 1, text: 'Saved.', at: 5, undo: () => {}, replay: [{ api: '/api/tell', body: {} }], whole }]);
	expect(kept[0].whole).toEqual({ parts: whole.parts });
	expect(readKept(JSON.parse(JSON.stringify(kept)), 6)[0].whole).toEqual({ parts: whole.parts });
	expect(readKept([{ ...kept[0], whole: { parts: 'x' } }], 6)[0].whole).toBeUndefined();
});

describe("the band's face, which the server draws before the page has read its band", () => {
	const step = { action: '/habits?/rename' as const, fields: { id: 'h1', name: 'Walk' } };
	const now = 1_000_000_000;
	const lines = [
		e(4, { text: 'Logged Magnesium.', undo: () => {}, replay: [step], at: now - 1000, also: { label: 'Past days too', run: () => {}, replay: [step] } }),
		e(3, { text: 'Moved a card.', undo: () => {}, at: now - 1500 }),
		e(2, { text: 'Logged Water.', undo: () => {}, replay: [step], at: now - 2000 }),
		e(1, { text: 'Renamed.', undo: () => {}, replay: [step], at: now - 26 * 3600_000 })
	];
	const cookie = (f: unknown) => JSON.stringify(f);
	it('is the newest line a reload keeps, with its other way and the times of the kept lines', () => {
		expect(faceOf('a1', lines, 0)).toEqual({ u: 'a1', t: 'Logged Magnesium.', o: 'Past days too', a: [now - 1000, now - 1500, now - 2000, now - 26 * 3600_000], h: 0 });
		expect(faceOf('a1', [e(1, { undo: () => {} })], 0)).toBeNull();
	});
	it('reads back as keepBand will show it: lines less than a day old, hidden while nothing is newer', () => {
		expect(readFace(cookie(faceOf('a1', lines, 0)), 'a1', now)).toEqual({ text: 'Logged Magnesium.', also: 'Past days too', undo: true, count: 3, hidden: false });
		expect(readFace(cookie(faceOf('a1', lines, now - 1000)), 'a1', now)?.hidden).toBe(true);
		expect(readFace(cookie(faceOf('a1', lines, now - 1500)), 'a1', now)?.hidden).toBe(false);
	});
	it("is nothing for another account, a newest line gone, or what isn't a face", () => {
		expect(readFace(cookie(faceOf('a1', lines, 0)), 'a2', now)).toBeNull();
		// Nor a line from when other habits were private.
		expect(readFace(cookie(faceOf('a1', lines, 0)), 'a1', now, 'other')).toBeNull();
		expect(readFace(cookie(faceOf('a1', lines.map((l) => ({ ...l, under: 'other' })), 0)), 'a1', now, 'other')?.text).toBe('Logged Magnesium.');
		expect(readFace(cookie(faceOf('a1', lines, 0)), 'a1', now + 25 * 3600_000)).toBeNull();
		for (const junk of [undefined, '', 'junk', '{}', '[]', 'null']) expect(readFace(junk, 'a1', now)).toBeNull();
	});
});

describe('the band in two tabs', () => {
	const step = { action: '/?/undo' as const, fields: { occurrence: 'o1' } };
	const line = (id: number, text: string, at: number, o: Partial<Entry> = {}) => e(id, { text, at, undo: () => {}, replay: [step], ...o });
	const make = (k: { text: string; at?: number }): Entry => e(99, { text: k.text, at: k.at });
	const texts = (l: Entry[]) => l.map((x) => x.text);
	it('shows what the other posted, in its place by time, and keeps its own line of what both have', () => {
		const own = [line(2, 'Logged Water.', 200), e(3, { text: 'Not saved.', at: 150, error: true }), line(1, 'Logged German.', 100)];
		const was = keepable(own);
		const now = keepable([line(7, 'Added 1 min to Chemistry.', 300), ...own]);
		const next = followed(own, was, now, make);
		expect(texts(next)).toEqual(['Added 1 min to Chemistry.', 'Logged Water.', 'Not saved.', 'Logged German.']);
		expect(next[1]).toBe(own[0]);
		expect(texts(followed(next, now, now, make))).toEqual(texts(next));
	});
	it('lets go of what the other took back, and of nothing the other never had', () => {
		const own = [line(3, 'Skipped Walk.', 300), line(2, 'Logged Water.', 200), line(1, 'Logged German.', 100)];
		const was = keepable(own.slice(1));
		expect(texts(followed(own, was, keepable(own.slice(2)), make))).toEqual(['Skipped Walk.', 'Logged German.']);
		expect(texts(followed(own, was, [], make))).toEqual(['Skipped Walk.']);
	});
});
