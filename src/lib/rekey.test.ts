// The merge rules for one row per habit per day, on plain rows: which row is kept, what it takes
// from the others, where Entries go, and that running it again changes nothing.
import { describe, expect, it } from 'vitest';
import { planRekey, type RekeyDay, type RekeyEntry } from './rekey';

const idOf = (habitId: string, date: string) => `k:${habitId}|${date}`;
const day = (id: string, o: Partial<RekeyDay> = {}): RekeyDay => ({ id, habitId: 'h', date: '2026-12-01', status: 'due', level: null, notes: null, finishedAt: null, extra: false, picks: null, ...o });
const entry = (id: string, occurrenceId: string, path: string | null, sortOrder = 0, taskId = 't'): RekeyEntry => ({ id, occurrenceId, taskId, path, sortOrder });

describe('one row per habit per day', () => {
	it('gives a day its worked-out id, and keeps everything else', () => {
		const p = planRekey([day('random', { notes: '  as it was ' })], [entry('e1', 'random', 's1')], idOf);
		expect(p.days).toEqual([day('k:h|2026-12-01', { notes: '  as it was ' })]);
		expect(p.entries).toEqual([entry('e1', 'k:h|2026-12-01', 's1')]);
		expect([...p.alias]).toEqual([['random', 'k:h|2026-12-01']]);
		expect(p.merged).toEqual([]);
	});

	it('leaves days that already have their ids alone', () => {
		const d = day('k:h|2026-12-01');
		const p = planRekey([d, day('k:h|2026-12-02', { date: '2026-12-02' })], [entry('e1', d.id, null)], idOf);
		expect(p.touched.size).toBe(0);
		expect(p.alias.size).toBe(0);
		expect(p.entries).toEqual([entry('e1', d.id, null)]);
	});

	it('merges two rows for a day into the one with the strongest fact, keeping every fact', () => {
		const done = day('b', { status: 'done', finishedAt: 5, level: 'minimum', notes: 'felt good' });
		const open = day('a', { status: 'due', notes: 'second tab', picks: { s1: 't2' } });
		const p = planRekey(
			[open, done],
			[entry('d1', 'b', 's1', 0), entry('d2', 'b', 's1', 1), entry('o1', 'a', 's1', 0), entry('o2', 'a', 's2', 0), entry('o3', 'a', 's2', 1)],
			idOf
		);
		expect(p.days).toEqual([{ ...done, id: 'k:h|2026-12-01', notes: 'felt good\n\nsecond tab', picks: { s1: 't2' } }]);
		// The kept row's sets stay; the other's go after them only where the kept day had none.
		expect(p.entries).toEqual([entry('d1', 'k:h|2026-12-01', 's1', 0), entry('d2', 'k:h|2026-12-01', 's1', 1), entry('o2', 'k:h|2026-12-01', 's2', 2), entry('o3', 'k:h|2026-12-01', 's2', 3)]);
		expect(p.merged).toEqual([{ from: 'a', into: 'k:h|2026-12-01', day: open, entries: [entry('o1', 'a', 's1', 0)] }]);
		expect(new Map(p.alias)).toEqual(new Map([['a', 'k:h|2026-12-01'], ['b', 'k:h|2026-12-01']]));
	});

	it('takes the highest level of the done rows, and is extra only when every row was', () => {
		const p = planRekey([day('a', { status: 'done', level: 'minimum', finishedAt: 1, extra: true }), day('b', { status: 'done', level: 'stretch', finishedAt: 2 })], [], idOf);
		expect(p.days[0]).toMatchObject({ status: 'done', level: 'stretch', extra: false });
	});

	it('picks the same row whatever order the rows come in, and a second run changes nothing', () => {
		const rows = [day('x', { status: 'skipped' }), day('y', { status: 'missed' }), day('z', { status: 'skipped', finishedAt: 3 })];
		const one = planRekey(rows, [], idOf);
		const two = planRekey([...rows].reverse(), [], idOf);
		expect(one.days).toEqual(two.days);
		expect(one.days[0]).toMatchObject({ status: 'skipped', finishedAt: 3 });
		expect(one.merged.map((m) => m.from).sort()).toEqual(['x', 'y']);
		const again = planRekey(one.days, one.entries, idOf);
		expect(again.touched.size).toBe(0);
	});
});
