import { describe, expect, it } from 'vitest';
import { applyTo, daysAhead, firstDay, isNow, itemWords, latestDay, longWords, nextDay, oftenEnough, repeatWords, shape, sinceWords, standing, stood, type Repeat, type Todo } from './todos';
import { addDays } from './engine/dates';

// A Thursday.
const TODAY = '2027-01-14';
let n = 0;
const todo = (text: string, o: Partial<Todo> = {}): Todo => ({ id: `t${n++}`, text, date: null, by: false, time: null, someday: false, since: TODAY, kept: null, list: false, repeat: null, doneOn: null, items: [], at: n, ...o });
const names = (l: Todo[]) => l.map((t) => t.text);

describe('what stands on the card', () => {
	it('is what is for today, for a day gone by or for no day, and what was ticked today', () => {
		expect(isNow(todo('a'), TODAY)).toBe(true);
		expect(isNow(todo('a', { date: TODAY }), TODAY)).toBe(true);
		expect(isNow(todo('a', { date: '2027-01-12' }), TODAY)).toBe(true);
		expect(isNow(todo('a', { date: '2027-01-15' }), TODAY)).toBe(false);
		expect(isNow(todo('a', { someday: true }), TODAY)).toBe(false);
		expect(isNow(todo('a', { doneOn: TODAY }), TODAY)).toBe(true);
		// Ticked today, though it was for next week.
		expect(isNow(todo('a', { doneOn: TODAY, date: '2027-01-20' }), TODAY)).toBe(true);
		expect(isNow(todo('a', { doneOn: '2027-01-13' }), TODAY)).toBe(false);
	});

	it("goes today's by time, then days gone by, then the rest as written", () => {
		const s = shape([todo('free'), todo('evening', { date: TODAY, time: '18:00' }), todo('tue', { date: '2027-01-12' }), todo('wed', { date: '2027-01-13' }), todo('any time', { date: TODAY }), todo('morning', { date: TODAY, time: '09:00' })], TODAY);
		expect(names(s.today)).toEqual(['morning', 'evening', 'any time', 'wed', 'tue']);
		expect(names(s.any)).toEqual(['free']);
	});

	it('keeps one to do by a day on the card until then, soonest first', () => {
		const card = todo('card', { date: '2027-01-19', by: true });
		const s = shape([todo('free'), todo('tax', { date: '2027-01-31', by: true }), card, todo('on that day', { date: '2027-01-19' })], TODAY);
		expect(names(s.any)).toEqual(['card', 'tax', 'free']);
		expect(s.later.map((d) => names(d.todos))).toEqual([['on that day']]);
		expect(names(shape([card], '2027-01-19').today)).toEqual(['card']);
		expect(names(shape([card], '2027-01-21').today)).toEqual(['card']);
		expect(sinceWords('2027-01-19', '2027-01-21', true)).toMatch(/^was due Tue/);
		// It isn't asked about while its day is ahead, however long ago it was written.
		expect(shape([{ ...card, since: '2026-11-01' }], TODAY).ask).toBeNull();
	});

	it('folds what has no day and is over a week old, from two on', () => {
		const week = addDays(TODAY, -7);
		const old = (k: number) => Array.from({ length: k }, (_, i) => todo(`old${i}`, { since: addDays(week, -i) }));
		const fresh = Array.from({ length: 9 }, (_, i) => todo(`new${i}`, { since: addDays(TODAY, -6) }));
		expect(shape([...old(1), ...fresh], TODAY).older).toEqual([]);
		const s = shape([...old(4), ...fresh], TODAY);
		expect(names(s.any)).toEqual(names(fresh));
		expect(names(s.older)).toEqual(['old0', 'old1', 'old2', 'old3']);
		// Taking one away never makes the card longer: the fold is a line, and so is the last of them.
		const height = (k: number) => {
			const x = shape([...old(k), ...fresh], TODAY);
			return x.any.length + (x.older.length ? 1 : 0);
		};
		for (let k = 5; k > 0; k--) expect(height(k - 1)).toBeLessThanOrEqual(height(k));
	});

	it('never folds one because another was written, nor one with a day', () => {
		const old = [todo('old', { since: '2026-12-01' })];
		expect(shape([...old, ...Array.from({ length: 20 }, () => todo('new'))], TODAY).older).toEqual([]);
		expect(names(shape([...old, todo('x', { since: '2026-12-01' }), todo('today', { since: '2026-12-01', date: TODAY })], TODAY).today)).toEqual(['today']);
	});

	it('keeps a ticked one where it was', () => {
		const l = Array.from({ length: 6 }, (_, i) => todo(`n${i}`, i === 1 ? { doneOn: TODAY } : {}));
		expect(names(shape(l, TODAY).any)).toEqual(['n0', 'n1', 'n2', 'n3', 'n4', 'n5']);
	});
	it('keeps one ticked under Later or behind the fold there too, until the next day', () => {
		const old = todo('old', { since: '2026-12-20', doneOn: TODAY });
		const l = [todo('rent', { date: '2027-01-15', doneOn: TODAY }), todo('film', { someday: true, doneOn: TODAY }), old, todo('older', { since: '2026-12-10' })];
		const s = shape(l, TODAY);
		expect(s.later.map((g) => names(g.todos))).toEqual([['rent'], ['film']]);
		expect(names(s.older)).toEqual(['old', 'older']);
		expect([...s.today, ...s.any]).toEqual([]);
		expect(shape(l, '2027-01-15').later).toEqual([]);
	});
});

describe('Later', () => {
	it('goes by day and time, then Someday, then the lists put away', () => {
		const s = shape([todo('camping', { someday: true, list: true }), todo('film', { someday: true }), todo('rent', { date: '2027-02-01' }), todo('mum', { date: '2027-01-15', time: '18:00' }), todo('bank', { date: '2027-01-15', time: '09:00' })], TODAY);
		expect(s.later.map((d) => [d.waits, ...names(d.todos)])).toEqual([['2027-01-15', 'bank', 'mum'], ['2027-02-01', 'rent'], ['someday', 'film'], ['lists', 'camping']]);
	});
});

describe('what the card asks about', () => {
	it('is the one that has stood longest, from two weeks on', () => {
		const three = todo('three weeks', { since: addDays(TODAY, -21) });
		const two = todo('two weeks', { since: addDays(TODAY, -14) });
		expect(shape([two, three], TODAY).ask?.text).toBe('three weeks');
		expect(shape([todo('13 days', { since: addDays(TODAY, -13) })], TODAY).ask).toBeNull();
		expect(shape([three], TODAY, true).ask).toBeNull();
		expect(longWords(three, TODAY)).toBe('3 weeks');
		expect(longWords(todo('x', { since: addDays(TODAY, -95) }), TODAY)).toBe('3 months');
	});
	it('waits as long again once one was kept, and keeps it where it was', () => {
		const old = todo('old', { since: addDays(TODAY, -21) });
		const l = [old, todo('older', { since: addDays(TODAY, -30) })];
		const kept = applyTo(l, { do: 'set', id: l[1].id, set: { kept: true } }, TODAY);
		expect(names(shape(kept, TODAY).older)).toEqual(['old', 'older']);
		expect(shape(kept, TODAY).ask?.text).toBe('old');
		expect(shape([kept[1]], TODAY).ask).toBeNull();
		expect(shape([kept[1]], addDays(TODAY, 14)).ask?.text).toBe('older');
	});
	it('counts from its day, when that came after it was written', () => {
		expect(stood(todo('x', { since: '2026-11-01', date: '2027-01-12' }))).toBe('2027-01-12');
		// Kept after its day: from the day it was kept.
		expect(stood(todo('x', { since: '2027-01-13', date: '2026-12-01' }))).toBe('2027-01-13');
		expect(shape([todo('x', { since: '2026-11-01', someday: true })], TODAY).ask).toBeNull();
	});
});

describe('the days a menu offers', () => {
	it('go soonest first, and none twice', () => {
		expect(daysAhead(TODAY)).toEqual([
			{ label: 'Tomorrow', date: '2027-01-15' },
			{ label: 'Weekend', date: '2027-01-16' },
			{ label: 'Next week', date: '2027-01-18' }
		]);
		// On a Friday tomorrow is Saturday, so the weekend is Sunday; on a Saturday it is tomorrow; on a Sunday, tomorrow is next week.
		expect(daysAhead('2027-01-15').map((d) => d.label)).toEqual(['Tomorrow', 'Weekend', 'Next week']);
		expect(daysAhead('2027-01-16').map((d) => d.label)).toEqual(['Tomorrow', 'Next week']);
		expect(daysAhead('2027-01-17').map((d) => d.label)).toEqual(['Tomorrow']);
	});
});

describe('coming back', () => {
	const every = (n: number) => ({ kind: 'every' as const, every: n });
	const days = (...d: number[]) => ({ kind: 'days' as const, days: d });
	it('starts on the first of its days, today too', () => {
		expect(firstDay(days(3), TODAY)).toBe(TODAY);
		expect(firstDay(days(0, 6), TODAY)).toBe('2027-01-17');
		expect(firstDay({ kind: 'month', day: 1 }, TODAY)).toBe('2027-02-01');
		expect(firstDay({ kind: 'month', day: 31 }, '2027-02-03')).toBe('2027-02-28');
		expect(firstDay({ kind: 'month', day: 5 }, '2027-12-10')).toBe('2028-01-05');
	});
	it('comes back after the day it was done, never on one gone by', () => {
		// The bins, done a day late: the Thursday after.
		expect(nextDay(days(3), TODAY, '2027-01-15')).toBe('2027-01-21');
		// Done early: not that same Thursday again.
		expect(nextDay(days(3), TODAY, '2027-01-13')).toBe('2027-01-21');
		// Whole weeks keep their weekday, however late.
		expect(nextDay(every(14), TODAY, '2027-01-16')).toBe('2027-01-28');
		expect(nextDay(every(7), TODAY, '2027-01-25')).toBe('2027-01-28');
		// Other numbers count from the day it was done.
		expect(nextDay(every(10), TODAY, '2027-01-16')).toBe('2027-01-26');
		expect(nextDay({ kind: 'month', day: 31 }, '2027-01-31', '2027-01-31')).toBe('2027-02-28');
	});
	it('stands for its latest day when some went by', () => {
		expect(latestDay(days(3), '2026-12-10', TODAY)).toBe(TODAY);
		expect(latestDay(days(3), '2026-12-10', '2027-01-16')).toBe(TODAY);
		expect(latestDay(every(10), TODAY, '2027-01-20')).toBe(TODAY);
		expect(latestDay(every(7), '2027-01-20', TODAY)).toBe('2027-01-20');
	});
	it('stands for the day it gets to one by one, however long it was', () => {
		const step = (r: Repeat, d: string) => (r.kind === 'every' ? addDays(d, r.every) : firstDay(r, addDays(d, 1)));
		const repeats: Repeat[] = [every(1), every(3), every(7), days(3), days(0, 5, 6), { kind: 'month', day: 1 }, { kind: 'month', day: 31 }, { kind: 'year', month: 2, day: 29 }, { kind: 'year', month: 12, day: 31 }];
		for (const r of repeats)
			for (const from of ['2026-12-30', TODAY, '2027-02-28'])
				for (let n = 0, d = from; n < 800; n++) {
					const today = addDays(from, n);
					while (step(r, d) <= today) d = step(r, d);
					if (latestDay(r, from, today) !== d) expect.fail(`${JSON.stringify(r)} from ${from}, on ${today}: ${latestDay(r, from, today)}, not ${d}`);
				}
		expect(latestDay(every(1), '2010-01-01', TODAY)).toBe(TODAY);
	});
	it('stands there without a repeat too, and before its day', () => {
		const t = todo('x', { date: '2027-01-10', since: '2027-01-09' });
		expect(standing(t, TODAY)).toBe(t);
		expect(standing({ ...t, repeat: every(7) }, TODAY)).toMatchObject({ date: '2027-01-10', since: '2027-01-09' });
		expect(standing({ ...t, repeat: every(2), kept: '2027-01-13' }, TODAY)).toMatchObject({ date: TODAY, since: TODAY, kept: null });
		expect(standing({ ...t, repeat: every(2), kept: '2027-01-15' }, '2027-01-15')).toMatchObject({ date: TODAY, kept: '2027-01-15' });
		// Ticked, it stays on the day it was ticked for.
		expect(standing({ ...t, repeat: every(2), doneOn: '2027-01-13' }, TODAY)).toMatchObject({ date: '2027-01-12' });
	});
	it('is a habit by its nature only when it is often', () => {
		expect([every(1), every(2), days(0, 2, 4)].map(oftenEnough)).toEqual([true, true, true]);
		expect([every(3), every(7), days(3), days(0, 3)].map(oftenEnough)).toEqual([false, false, false, false]);
		expect(oftenEnough({ kind: 'month', day: 1 })).toBe(false);
	});
});

it('says how far a list is', () => {
	expect(itemWords([])).toBe('nothing on it yet');
	expect(itemWords([{ id: 'a', text: 'a', done: true }, { id: 'b', text: 'b', done: false }])).toBe('1 of 2');
});

describe('every year', () => {
	const bday = { kind: 'year' as const, month: 3, day: 3 };
	it('comes back on its day, and the last of February in a year without a 29th', () => {
		expect(firstDay(bday, TODAY)).toBe('2027-03-03');
		expect(firstDay(bday, '2027-03-04')).toBe('2028-03-03');
		expect(nextDay(bday, '2027-03-03', '2027-03-05')).toBe('2028-03-03');
		expect(latestDay(bday, '2025-03-03', '2027-03-10')).toBe('2027-03-03');
		expect(firstDay({ kind: 'year', month: 2, day: 29 }, TODAY)).toBe('2027-02-28');
		expect(repeatWords(bday)).toBe('every year on 3 March');
	});
});

describe('a list put away after it was used', () => {
	const list = (o: Partial<Todo> = {}) => todo('Groceries', { list: true, items: [{ id: 'a', text: 'Oats', done: true }, { id: 'b', text: 'Tea', done: false }], ...o });
	it('leaves itself behind as done where it stood, and Undo takes that away again', () => {
		const t = list();
		const l = applyTo([todo('x'), t], { do: 'stow', id: t.id, done: 'copy' }, TODAY);
		expect(names(shape(l, TODAY).any)).toEqual(['x', 'Groceries']);
		expect(l.find((x) => x.id === 'copy')).toMatchObject({ doneOn: TODAY, list: false });
		expect(l.find((x) => x.id === t.id)).toMatchObject({ doneOn: null, someday: true, items: [{ done: false }, { done: false }] });
		expect(applyTo(l, { do: 'put', todo: t, without: 'copy' }, TODAY).map((x) => x.id)).not.toContain('copy');
	});
	it('leaves nothing when nothing on it was ticked', () => {
		const t = list({ items: [{ id: 'a', text: 'Oats', done: false }] });
		expect(applyTo([t], { do: 'stow', id: t.id, done: 'copy' }, TODAY)).toHaveLength(1);
	});
});
