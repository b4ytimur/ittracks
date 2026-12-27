// What of a line read back can be changed, and what each part can be instead.
import { describe, expect, it } from 'vitest';
import { STARTER } from '../units';
import { saidParts, type SaidHere } from './choices';
import { readHabit } from './read';

const AREAS = [{ id: 'h', name: 'Health' }, { id: 'm', name: 'Mind' }];
const said = (line: string) => readHabit(line, STARTER)!;
const parts = (line: string, own: Partial<SaidHere> = {}, areas = AREAS) => saidParts({ ...said(line), areaId: null, ...own }, said(line), areas);
const now = (line: string, own: Partial<SaidHere> = {}, areas = AREAS) => parts(line, own, areas).map((p) => `${p.name}: ${p.now.said}`);
const one = (id: string, line: string, own: Partial<SaidHere> = {}) => parts(line, own).find((p) => p.id === id)!;

describe('The parts of a line read back', () => {
	it('has the ones its kind can have, in the order they are said', () => {
		expect(now('read 10 pages every evening')).toEqual(['What kind: to do', 'How much: 10 pages', 'How often: every day', 'When: in the evening', 'Area: no Area']);
		expect(now('track my mood')).toEqual(['What kind: to keep track of', 'How often: every day', 'When: any time', 'Area: no Area']);
		expect(now('stop hitting snooze')).toEqual(['What kind: to stop', 'Area: no Area']);
	});
	it('leaves out an amount nobody said, and the Area while there are none', () => {
		expect(now('meditate', {}, [])).toEqual(['What kind: to do', 'How often: every day', 'When: any time']);
	});
	it('offers the amount that was said again after it was taken off', () => {
		const off = one('amount', 'read 10 pages', { amount: null, unit: null });
		expect(off.now.said).toBe('just done');
		expect(off.choices.map((c) => c.said)).toEqual(['10 pages', 'just done']);
		expect(off.choices[0].change).toEqual({ amount: said('read 10 pages').amount, unit: said('read 10 pages').unit });
	});
	it('puts what was said first when it is not one of the usual choices, and only then', () => {
		const days = one('days', 'call mum on Sundays');
		expect(days.choices[0]).toBe(days.now);
		expect(days.now.said).toBe('on Sunday');
		const usual = one('days', 'read');
		expect(usual.choices).toHaveLength(days.choices.length - 1);
		expect(one('part', 'stretch at 7am').choices.map((c) => c.said)).toEqual(['at 07:00', 'any time', 'in the morning', 'in the afternoon', 'in the evening', 'at night']);
	});
	it('drops the other times with the first, and says one for something to keep track of', () => {
		const line = 'take 2 tablets at 8 and 20';
		expect(now(line, {}, [])).toEqual(['What kind: to do', 'How much: 2 tablets each time', 'How often: every day', 'When: at 08:00 and 20:00']);
		const evening = one('part', line).choices.find((c) => c.said === 'in the evening')!.change;
		expect(now(line, evening, [])).toEqual(['What kind: to do', 'How much: 2 tablets', 'How often: every day', 'When: in the evening']);
		expect(now(line, { track: true, amount: null }, []).at(-1)).toBe('When: at 08:00');
	});
	it('always has what it is now among its choices, once', () => {
		for (const line of ['read 10 pages every evening', 'track my mood', 'stop hitting snooze', 'call mum on Sundays at 6 pm', 'shave every 3 days'])
			for (const p of parts(line)) {
				expect(p.choices.filter((c) => c.key === p.now.key), `${line}: ${p.name}`).toEqual([p.now]);
				expect(new Set(p.choices.map((c) => c.key)).size).toBe(p.choices.length);
			}
	});
	it('says each choice as a word of the sentence and on a line of its own', () => {
		expect(one('part', 'read').choices.map((c) => c.alone)).toEqual(['Any time', 'In the morning', 'In the afternoon', 'In the evening', 'At night']);
		expect(one('area', 'read', { areaId: 'm' }).now).toMatchObject({ said: 'in Mind', alone: 'Mind' });
		expect(one('area', 'read').choices.map((c) => c.alone)).toEqual(['None', 'Health', 'Mind']);
	});
	it('takes the amount off when it becomes a tracker, which keeps none', () => {
		const kind = one('kind', 'read 10 pages');
		expect(kind.choices.find((c) => c.key === 'track')!.change).toEqual({ stop: false, track: true, amount: null });
		expect(kind.choices.find((c) => c.key === 'stop')!.change).toEqual({ stop: true, track: false });
	});
});
