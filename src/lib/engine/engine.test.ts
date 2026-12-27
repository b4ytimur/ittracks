import { describe, expect, it } from 'vitest';
import { dueOn, nextInRotation, turnOf, type Done, type Rotation, type Schedule } from './schedule';
import { missedDays } from './unlogged';
import { pickNext, pickTask, seededTie, type Candidate } from './fill';
import { buildStreak, daysSinceSlip, longestRun } from './streak';

// 2026-11-23 is a Monday.
const MON = '2026-11-23';

describe('weekly schedule', () => {
	const s: Schedule = { kind: 'weekly', days: { 0: 'A', 1: 'B', 2: 'C' } };
	it('puts the pinned Variant on its weekday', () => {
		expect(dueOn(s, [], MON)).toBe('A');
		expect(dueOn(s, [], '2026-11-24')).toBe('B');
		expect(dueOn(s, [], '2026-11-26')).toBeNull();
	});
});

describe('interval schedule', () => {
	const s: Schedule = { kind: 'interval', every: 3, start: MON, variantId: 'A' };
	it('is due every third day from the start', () => {
		expect(dueOn(s, [], MON)).toBe('A');
		expect(dueOn(s, [], '2026-11-25')).toBeNull();
		expect(dueOn(s, [], '2026-11-26')).toBe('A');
		expect(dueOn(s, [], '2026-11-22')).toBeNull();
	});
});

describe('frequency schedule', () => {
	const s: Schedule = { kind: 'frequency', times: 2, period: 'week', variantId: 'A' };
	it('stays due until done N times this week', () => {
		const h: Done[] = [{ date: MON, variantId: 'A', status: 'done' }];
		expect(dueOn(s, h, '2026-11-24')).toBe('A');
		h.push({ date: '2026-11-24', variantId: 'A', status: 'done' });
		expect(dueOn(s, h, '2026-11-25')).toBeNull();
		// A new week resets the count.
		expect(dueOn(s, h, '2026-11-30')).toBe('A');
	});
});

describe('rotation by Variant', () => {
	const order = [
		{ variantId: 'A', restDays: 2 },
		{ variantId: 'B', restDays: 1 },
		{ variantId: 'C', restDays: 1 }
	];
	const wait: Rotation = {
		kind: 'rotation',
		step: 'variant',
		order,
		onMiss: 'wait',
		weekdays: [],
		start: MON
	};
	const skip: Rotation = { ...wait, onMiss: 'skip' };

	it('starts with the first Variant on the start date', () => {
		expect(dueOn(wait, [], MON)).toBe('A');
	});

	it('respects the rest gap after a Variant', () => {
		const h: Done[] = [{ date: MON, variantId: 'A', status: 'done' }];
		expect(dueOn(wait, h, '2026-11-24')).toBeNull();
		expect(dueOn(wait, h, '2026-11-25')).toBeNull();
		expect(dueOn(wait, h, '2026-11-26')).toBe('B');
	});

	it('wait mode keeps a missed Variant due', () => {
		const h: Done[] = [{ date: MON, variantId: 'A', status: 'done' }];
		expect(dueOn(wait, h, '2026-11-28')).toBe('B');
	});

	it('skip mode moves on after a missed day', () => {
		const h: Done[] = [{ date: MON, variantId: 'A', status: 'done' }];
		// B was due on the 26th and missed; C follows after B's 1 rest day.
		expect(dueOn(skip, h, '2026-11-27')).toBeNull();
		expect(dueOn(skip, h, '2026-11-28')).toBe('C');
	});

	it('wraps around after the last Variant', () => {
		const h: Done[] = [{ date: MON, variantId: 'C', status: 'done' }];
		expect(nextInRotation(wait, h, '2026-11-24')).toEqual({
			variantId: 'A',
			dueFrom: '2026-11-25'
		});
	});

	it('a skip moves the rotation forward like a done', () => {
		const h: Done[] = [{ date: MON, variantId: 'A', status: 'skipped' }];
		expect(dueOn(wait, h, '2026-11-26')).toBe('B');
	});

	describe('a Variant that comes more than once (A, B, A, C)', () => {
		const twice: Rotation = { ...wait, order: ['A', 'B', 'A', 'C'].map((variantId) => ({ variantId, restDays: 0 })) };
		const done = (date: string, variantId: string): Done => ({ date, variantId, status: 'done' });

		it('takes each turn in order, so the second A is followed by C', () => {
			expect(dueOn(twice, [done(MON, 'A')], '2026-11-24')).toBe('B');
			expect(dueOn(twice, [done(MON, 'A'), done('2026-11-24', 'B')], '2026-11-25')).toBe('A');
			expect(dueOn(twice, [done(MON, 'A'), done('2026-11-24', 'B'), done('2026-11-25', 'A')], '2026-11-26')).toBe('C');
			expect(dueOn(twice, [done(MON, 'A'), done('2026-11-24', 'B'), done('2026-11-25', 'A'), done('2026-11-26', 'C')], '2026-11-27')).toBe('A');
		});

		it('keeps the rest days of the turn taken', () => {
			const rests: Rotation = { ...twice, order: [{ variantId: 'A', restDays: 0 }, { variantId: 'B', restDays: 0 }, { variantId: 'A', restDays: 3 }, { variantId: 'C', restDays: 0 }] };
			expect(nextInRotation(rests, [done(MON, 'A'), done('2026-11-24', 'B'), done('2026-11-25', 'A')], '2026-11-26')).toEqual({ variantId: 'C', dueFrom: '2026-11-29' });
		});

		it('skipping ahead counts the turns missed before a log', () => {
			const skipping: Rotation = { ...twice, onMiss: 'skip' };
			// B was missed on the 24th, so the A on the 25th is the second A.
			const h = [done(MON, 'A'), done('2026-11-25', 'A')];
			expect(turnOf(skipping, h)).toBe(2);
			expect(dueOn(skipping, h, '2026-11-26')).toBe('C');
		});

		it('a Variant that comes once is found by its id, as before', () => {
			expect(turnOf(twice, [done(MON, 'C')])).toBe(3);
			expect(turnOf(twice, [done(MON, 'gone')])).toBe(-1);
			expect(turnOf(twice, [])).toBe(-1);
		});

		it('counts the misses of a waiting rotation from the turn taken', () => {
			const rows = [
				{ date: MON, status: 'done' as const, variantId: 'A' },
				{ date: '2026-11-24', status: 'done' as const, variantId: 'B' },
				{ date: '2026-11-25', status: 'done' as const, variantId: 'A' }
			];
			expect(missedDays(twice, rows, MON, '2026-11-26', '2026-11-27')).toEqual([
				{ date: '2026-11-26', variantId: 'C' },
				{ date: '2026-11-27', variantId: 'C' }
			]);
			expect(missedDays({ ...twice, onMiss: 'skip' }, rows, MON, '2026-11-26', '2026-11-27')).toEqual([
				{ date: '2026-11-26', variantId: 'C' },
				{ date: '2026-11-27', variantId: 'A' }
			]);
		});
	});
});

describe('rotation by week', () => {
	const s: Schedule = {
		kind: 'rotation',
		step: 'week',
		order: [
			{ variantId: 'A', restDays: 0 },
			{ variantId: 'B', restDays: 0 }
		],
		onMiss: 'wait',
		weekdays: [0, 3],
		start: MON
	};
	it('alternates Variants each week on the chosen days', () => {
		expect(dueOn(s, [], MON)).toBe('A');
		expect(dueOn(s, [], '2026-11-26')).toBe('A');
		expect(dueOn(s, [], '2026-11-24')).toBeNull();
		expect(dueOn(s, [], '2026-11-30')).toBe('B');
		expect(dueOn(s, [], '2026-12-07')).toBe('A');
	});
});

describe('fill rules', () => {
	const library: Candidate[] = [
		{ id: 'dips', tags: { triceps: 3, chest: 2 }, lastDone: '2026-11-20' },
		{ id: 'pushdown', tags: { triceps: 3 }, lastDone: null },
		{ id: 'skullcrusher', tags: { triceps: 3, 'inner shoulders': 2 }, lastDone: '2026-11-01' },
		{ id: 'row', tags: { 'upper back': 3, triceps: 1 }, lastDone: null }
	];

	const rank = (_: string, level: number) => level;

	it('compares levels by where they stand, not by their number', () => {
		// Level 7 was added later and stands between 2 and 1.
		const order = [0, 1, 3, 4, 0, 0, 0, 2];
		const own = [{ id: 'a', tags: { triceps: 7 }, lastDone: null }];
		expect(pickTask({ must: { triceps: 2 } }, own, (_, l) => order[l])).toBeNull();
		expect(pickTask({ must: { triceps: 1 } }, own, (_, l) => order[l])).toBe('a');
	});

	it('applies must and must-not rules', () => {
		const pick = pickTask({ must: { triceps: 2 }, mustNot: { chest: 1 } }, library, rank, new Set(), () => 0);
		expect(['pushdown', 'skullcrusher']).toContain(pick);
	});

	it('prefers Tags, then the least recently done', () => {
		expect(pickTask({ must: { triceps: 2 }, prefer: ['inner shoulders'] }, library, rank)).toBe(
			'skullcrusher'
		);
		expect(pickTask({ must: { triceps: 2 } }, library, rank)).toBe('pushdown');
	});

	it('does not repeat a Task within one Occurrence', () => {
		expect(pickTask({ must: { triceps: 2 } }, library, rank, new Set(['pushdown']))).toBe('skullcrusher');
	});

	it('asked for another again and again, offers every match before one comes back', () => {
		const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, tags: { prompt: 1 }, lastDone: i ? `2026-12-${10 + (i % 3)}` : null }));
		const tie = seededTie('drawing|2026-12-25|slot');
		let now: string | null = 'a';
		const seen = Array.from({ length: 6 }, () => (now = pickNext({ must: { prompt: 1 } }, six, rank, new Set(), tie, now)));
		expect([...seen].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
		expect(seen[5]).toBe('a');
		// A pick that isn't among them (swapped in by hand) starts from the first; the only match has no other.
		expect(pickNext({ must: { prompt: 1 } }, six, rank, new Set(), tie, 'z')).toBe('a');
		expect(pickNext({ must: { prompt: 1 } }, six.slice(0, 1), rank, new Set(), tie, 'a')).toBeNull();
		expect(pickNext({ must: { calves: 1 } }, six, rank, new Set(), tie, null)).toBeNull();
	});

	it('returns null when nothing matches', () => {
		expect(pickTask({ must: { calves: 1 } }, library, rank)).toBeNull();
	});

	it('with a seeded tie-break, picks the same Task for the same day in whatever order the Library comes', () => {
		// Never done, no preferred Tags: all tie, so only the tie-break decides.
		const fresh: Candidate[] = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, tags: { triceps: 3 }, lastDone: null }));
		const pick = (seed: string, lib: Candidate[]) => pickTask({ must: { triceps: 2 } }, lib, rank, new Set(), seededTie(seed));
		for (const day of ['h|2026-12-01|s', 'h|2026-12-02|s', 'h|2026-12-03|s']) expect(pick(day, [...fresh].reverse())).toBe(pick(day, fresh));
		const days = Array.from({ length: 30 }, (_, i) => pick(`h|2026-11-${String(i + 1).padStart(2, '0')}|s`, fresh));
		expect(new Set(days).size).toBeGreaterThan(3);
		const t = seededTie('x');
		expect(t('a')).toBe(t('a'));
		expect(t('a')).toBeGreaterThanOrEqual(0);
		expect(t('a')).toBeLessThan(1);
	});
});

describe('streaks', () => {
	it('counts done back to the last miss; a skip adds nothing', () => {
		expect(buildStreak(['done', 'missed', 'done', 'skipped', 'done', 'due'])).toBe(2);
		expect(buildStreak([])).toBe(0);
	});

	it('resets the break-habit counter on a slip', () => {
		expect(daysSinceSlip([], '2026-11-01', '2026-11-20')).toBe(19);
		expect(daysSinceSlip(['2026-11-20'], '2026-11-01', '2026-11-20')).toBe(0);
		expect(daysSinceSlip(['2026-11-20'], '2026-11-01', '2026-11-21')).toBe(1);
	});

	it('finds the longest slip-free run', () => {
		// The counter reads 10 on the morning of Nov 11, resets with that day's slip, then reaches 4.
		expect(longestRun(['2026-11-11'], '2026-11-01', '2026-11-15')).toBe(10);
		expect(longestRun([], '2026-11-01', '2026-11-15')).toBe(14);
	});
});

// ---------- Atomic Habits additions ----------
import { streak, type Mark } from './streak';
import { makesLoop, orderByCue } from './stack';
import { topTriggers } from './triggers';

const STATUS: Record<string, Mark['status']> = { D: 'done', m: 'done', M: 'missed', S: 'skipped', _: 'due' };
/** One Mark per day from `start`: D done, m done at Minimum, M missed, S skipped, _ due. */
const marks = (seq: string, start = MON): Mark[] =>
	[...seq].map((c, i) => ({
		date: new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
		status: STATUS[c],
		level: c === 'm' ? 'minimum' : null
	}));

describe('streak rules', () => {
	it('strict: any miss resets', () => {
		expect(streak(marks('DDMDD'), { kind: 'strict' }).value).toBe(2);
	});

	it('never miss twice forgives a single miss', () => {
		expect(streak(marks('DDMDD'), { kind: 'neverTwice' }).value).toBe(4);
	});

	it('never miss twice ends at two misses in a row', () => {
		expect(streak(marks('DDMMD'), { kind: 'neverTwice' }).value).toBe(1);
		expect(streak(marks('DDMM'), { kind: 'neverTwice' }).value).toBe(0);
	});

	it('never miss twice flags the day after a miss', () => {
		const r = streak(marks('DDDM_'), { kind: 'neverTwice' });
		expect(r).toEqual({ value: 3, unit: 'streak', atRisk: true });
		expect(streak(marks('DDMD'), { kind: 'neverTwice' }).atRisk).toBe(false);
	});

	it('grace days allow N misses per week', () => {
		// MON..SUN: D M D M D: two misses in one week; one allowed.
		expect(streak(marks('DMDMD'), { kind: 'grace', misses: 1, period: 'week' }).value).toBe(2);
		expect(streak(marks('DMDMD'), { kind: 'grace', misses: 2, period: 'week' }).value).toBe(3);
	});

	it('consistency is the share done over the last N days, ignoring skips', () => {
		const r = streak(marks('DMDSD'), { kind: 'consistency', days: 30 }, { today: '2026-11-27' });
		expect(r).toEqual({ value: 75, unit: 'percent', atRisk: false });
	});

	it('a skip neither adds to the streak nor breaks it, under every rule', () => {
		// Done, then a skip: still 1, never 2.
		expect(streak(marks('DS'), { kind: 'strict' }).value).toBe(1);
		expect(streak(marks('DS'), { kind: 'neverTwice' }).value).toBe(1);
		expect(streak(marks('DS'), { kind: 'grace', misses: 1, period: 'week' }).value).toBe(1);
		// Skips can't build a streak from nothing.
		expect(streak(marks('SSS'), { kind: 'strict' }).value).toBe(0);
		// A skip between two done days doesn't break the run.
		expect(streak(marks('DSD'), { kind: 'strict' }).value).toBe(2);
	});

	it('never miss twice: a skip between two misses still makes two misses in a row', () => {
		expect(streak(marks('DDMSM'), { kind: 'neverTwice' }).value).toBe(0);
		expect(streak(marks('DDMS'), { kind: 'neverTwice' }).atRisk).toBe(true);
	});

	it('a Minimum keeps the streak unless the habit says otherwise', () => {
		expect(streak(marks('DmD'), { kind: 'strict' }).value).toBe(3);
		expect(streak(marks('DmD'), { kind: 'strict' }, { minimumCounts: false }).value).toBe(1);
	});
});

describe('stacking order', () => {
	it('orders by cue time and puts stacked habits after their anchor', () => {
		const out = orderByCue([
			{ id: 'read', time: null, afterId: 'coffee' },
			{ id: 'gym', time: '18:00', afterId: null },
			{ id: 'coffee', time: '07:00', afterId: null },
			{ id: 'stretch', time: null, afterId: 'gym' },
			{ id: 'misc', time: null, afterId: null }
		]).map((x) => x.id);
		expect(out).toEqual(['coffee', 'read', 'gym', 'stretch', 'misc']);
	});

	it('still shows habits stuck in a loop', () => {
		const out = orderByCue([
			{ id: 'a', time: null, afterId: 'b' },
			{ id: 'b', time: null, afterId: 'a' }
		]);
		expect(out).toHaveLength(2);
	});

	it('detects loops before saving', () => {
		const anchors = new Map<string, string | null>([
			['a', null],
			['b', 'a'],
			['c', 'b']
		]);
		expect(makesLoop('a', 'c', anchors)).toBe(true);
		expect(makesLoop('d', 'c', anchors)).toBe(false);
	});
});

describe('slip triggers', () => {
	const slip = (feeling: string | null, place: string | null, time: string | null) => ({
		count: 1,
		feeling,
		place,
		time,
		withWhom: null
	});
	it('reports the most common context once there are enough slips', () => {
		const top = topTriggers([
			slip('Bored', 'home', '22:30'),
			slip('Bored', 'home', '23:00'),
			slip('Stressed', 'work', '14:00'),
			slip('Bored', null, null)
		]);
		expect(top[0]).toEqual({ kind: 'feeling', label: 'bored', percent: 75 });
		// Of all four: the one with no place noted counts too.
		expect(top.find((t) => t.kind === 'place')).toEqual({ kind: 'place', label: 'home', percent: 50 });
		expect(topTriggers(['Alex', 'alex', 'Alex', null].map((withWhom) => ({ ...slip('Bored', null, null), withWhom }))).find((t) => t.kind === 'with')).toEqual({ kind: 'with', label: 'Alex', percent: 75 });
		expect(topTriggers([slip('Bored', null, null)])).toEqual([]);
	});
});

describe('streak labels', () => {
	it('shows nothing for consistency before there is any history', async () => {
		const { describeStreak } = await import('./streak');
		const rule = { kind: 'consistency', days: 30 } as const;
		expect(describeStreak(streak([], rule, { today: MON }), rule)).toBe('');
		expect(describeStreak(streak(marks('DM'), rule, { today: '2026-11-24' }), rule)).toBe('50% over 30 days');
	});
});

// ---------- P2 additions ----------
import { chainCells, forgivenMisses } from './chain';
import { brokenIn, brokenOn, changeLimit, limitOn, nextDrop, openOn, roomOn, usedIn, withinOn, withinStreak, periodOn, type Limit } from './limit';
import { hitsInARow, raise } from './progression';

describe('chain view', () => {
	it('marks single misses forgiven under never miss twice, double misses not', () => {
		const m = marks('DMDMMD');
		const f = forgivenMisses(m, { kind: 'neverTwice' });
		expect([...f]).toEqual(['2026-11-24']);
		expect(forgivenMisses(m, { kind: 'strict' }).size).toBe(0);
	});

	it('looks past skips when deciding whether a miss was forgiven', () => {
		// Miss, skip, miss: two misses in a row, so neither is forgiven.
		expect(forgivenMisses(marks('DMSMD'), { kind: 'neverTwice' }).size).toBe(0);
		expect([...forgivenMisses(marks('DMSD'), { kind: 'neverTwice' })]).toEqual(['2026-11-24']);
	});

	it('marks misses within the grace allowance', () => {
		const f = forgivenMisses(marks('MDMD'), { kind: 'grace', misses: 1, period: 'week' });
		expect([...f]).toEqual([MON]);
	});

	it('lays out one cell per day with rest days and the future', () => {
		const cells = chainCells(marks('Dm'), { kind: 'strict' }, MON, '2026-11-26', '2026-11-25');
		expect(cells.map((c) => c.cell.kind)).toEqual(['done', 'done', 'rest', 'future']);
		expect(cells[1].cell).toEqual({ kind: 'done', level: 'minimum' });
	});
});

describe('reduce mode', () => {
	const l: Limit = { max: 3, period: 'day', taper: { by: 1, every: 'week' }, start: MON };
	it('tapers the limit and never goes below zero', () => {
		expect(limitOn(l, MON)).toBe(3);
		expect(limitOn(l, '2026-11-30')).toBe(2);
		expect(limitOn(l, '2027-01-04')).toBe(0);
		expect(limitOn({ ...l, taper: { by: 1, every: 'month' } }, '2026-12-22')).toBe(3);
		expect(limitOn({ ...l, taper: { by: 1, every: 'month' } }, '2026-12-23')).toBe(2);
	});

	it('stops tapering at the floor and says when it drops next', () => {
		const floored: Limit = { ...l, taper: { by: 1, every: 'week', floor: 1 } };
		expect(limitOn(floored, '2027-01-04')).toBe(1);
		expect(nextDrop(l, MON)).toEqual({ date: '2026-11-30', max: 2 });
		expect(nextDrop(floored, '2026-12-07')).toBeNull();
		expect(nextDrop({ ...l, taper: null }, MON)).toBeNull();
		// A week has one limit all week, whatever day the taper counts from: the lower one starts on a Monday.
		const fri: Limit = { max: 3, period: 'week', taper: { by: 1, every: 'week' }, start: '2026-12-25' };
		expect(['2026-12-28', '2027-01-01', '2027-01-03', '2027-01-04'].map((d) => limitOn(fri, d))).toEqual([3, 3, 3, 2]);
		expect(nextDrop(fri, '2026-12-28')).toEqual({ date: '2027-01-04', max: 2 });
		const drinks = [{ date: '2026-12-29', count: 3 }];
		expect(withinOn(fri, drinks, '2027-01-02')).toBe(usedIn(fri, drinks, '2027-01-02') <= limitOn(fri, '2027-01-02'));
	});

	it('a changed limit leaves the days before it as they were', () => {
		const five = changeLimit(null, { max: 5, period: 'day', taper: null }, '2026-11-02');
		const three = changeLimit(five, { max: 3, period: 'day', taper: null }, '2026-11-20');
		expect([limitOn(three, '2026-11-19'), limitOn(three, '2026-11-20')]).toEqual([5, 3]);
		const slips = [{ date: '2026-11-18', count: 5 }, { date: '2026-11-21', count: 3 }];
		expect(withinStreak(three, slips, '2026-11-02', '2026-11-22')).toBe(21);
		expect(withinStreak(three, [...slips, { date: '2026-11-21', count: 1 }], '2026-11-02', '2026-11-22')).toBe(1);
		// Saved again unchanged, or changed back the same day: nothing new to remember.
		expect(changeLimit(three, { max: 3, period: 'day', taper: null }, '2026-11-25')).toBe(three);
		// Changed on the day it was made, for a habit that counts from before: its past days keep the first limit.
		const set = changeLimit(null, { max: 3, period: 'week', taper: null }, '2026-12-25');
		const lower = changeLimit(set, { max: 2, period: 'week', taper: null }, '2026-12-25', '2026-12-11');
		expect([limitOn(lower, '2026-12-13'), limitOn(lower, '2026-12-25')]).toEqual([3, 2]);
		expect(changeLimit(set, { max: 2, period: 'week', taper: null }, '2026-12-25').earlier).toBeUndefined();
		expect(changeLimit(three, { max: 5, period: 'day', taper: null }, '2026-11-20')).toEqual(five);
		expect(changeLimit(three, { max: 4, period: 'day', taper: null }, '2026-11-20')).toEqual({ ...three, max: 4 });
		// Per week from a Wednesday on: the days before are judged one by one, the rest by the week.
		const week = changeLimit(five, { max: 6, period: 'week', taper: null }, '2026-11-25');
		expect(withinOn(week, [{ date: '2026-11-24', count: 6 }], '2026-11-24')).toBe(false);
		expect(withinStreak(week, [{ date: '2026-11-23', count: 5 }, { date: '2026-11-24', count: 2 }], '2026-11-16', '2026-11-26')).toBe(0);
		expect(withinStreak(week, [{ date: '2026-11-17', count: 5 }, { date: '2026-11-18', count: 5 }], '2026-11-16', '2026-11-26')).toBe(2);
	});

	it('a limit a week changed in the middle of one: a lower one starts on Monday, a higher one counts for the week', () => {
		// Fri 25 December 2026; the week began on the 21st.
		const [mon, fri, next] = ['2026-12-21', '2026-12-25', '2026-12-28'];
		const three = changeLimit(null, { max: 3, period: 'week', taper: null }, '2026-12-07');
		const slips = [{ date: '2026-12-08', count: 2 }, { date: '2026-12-15', count: 4 }, { date: '2026-12-22', count: 1 }, { date: '2026-12-23', count: 1 }];
		const one = changeLimit(three, { max: 1, period: 'week', taper: null }, fri);
		expect([limitOn(one, '2026-12-23'), limitOn(one, fri), limitOn(one, next)]).toEqual([3, 3, 1]);
		expect(withinStreak(one, slips, '2026-12-07', fri)).toBe(1);
		expect(nextDrop(one, fri)).toEqual({ date: next, max: 1 });
		const five = changeLimit(three, { max: 5, period: 'week', taper: null }, fri);
		expect([limitOn(five, '2026-12-20'), limitOn(five, mon), limitOn(five, fri)]).toEqual([3, 5, 5]);
		// Another change before Monday is one from the limit still in force.
		expect(changeLimit(one, { max: 3, period: 'week', taper: null }, '2026-12-26')).toEqual(three);
		expect(changeLimit(one, { max: 5, period: 'week', taper: null }, '2026-12-26')).toEqual(five);
		// On a Monday a lower one is this week's.
		expect(limitOn(changeLimit(three, { max: 1, period: 'week', taper: null }, mon), mon)).toBe(1);
	});

	it('a limit changed from days to weeks leaves the days before counted by the day', () => {
		const two = changeLimit(null, { max: 2, period: 'day', taper: null }, '2026-12-14');
		const week = changeLimit(two, { max: 10, period: 'week', taper: null }, '2026-12-25');
		const slips = [{ date: '2026-12-16', count: 3 }, { date: '2026-12-18', count: 2 }];
		expect([periodOn(week, '2026-12-19'), periodOn(week, '2026-12-25')]).toEqual(['day', 'week']);
		expect(withinStreak(week, slips, '2026-12-14', '2026-12-19')).toBe(3);
	});

	it('counts days within the limit, back from today', () => {
		const slips = [
			{ date: MON, count: 5 },
			{ date: '2026-11-24', count: 2 },
			{ date: '2026-11-25', count: 3 }
		];
		const flat: Limit = { max: 3, period: 'day', taper: null, start: MON };
		expect(usedIn(flat, slips, '2026-11-25')).toBe(3);
		expect(withinStreak(flat, slips, MON, '2026-11-26')).toBe(3);
	});

	it('works per week too', () => {
		const week: Limit = { max: 10, period: 'week', taper: null, start: MON };
		const slips = [{ date: '2026-11-25', count: 11 }];
		expect(withinStreak(week, slips, MON, '2026-12-02')).toBe(1);
	});

	it('marks a day within a weekly limit until the week goes over', () => {
		// Up to 3 a week: 2 on Friday is fine, 1 on Saturday reaches 3, 1 on Sunday goes over.
		const week: Limit = { max: 3, period: 'week', taper: null, start: MON };
		const slips = [
			{ date: '2026-11-27', count: 2 },
			{ date: '2026-11-28', count: 1 },
			{ date: '2026-11-29', count: 1 },
			{ date: '2026-11-30', count: 1 }
		];
		expect(withinOn(week, slips, '2026-11-27')).toBe(true);
		expect(withinOn(week, slips, '2026-11-28')).toBe(true);
		expect(withinOn(week, slips, '2026-11-29')).toBe(false);
		// A new week starts from zero.
		expect(withinOn(week, slips, '2026-11-30')).toBe(true);
	});

	it('marks a day within a daily limit, following the taper', () => {
		const day: Limit = { max: 2, period: 'day', taper: { by: 1, every: 'week' }, start: MON };
		const slips = [
			{ date: MON, count: 2 },
			{ date: '2026-11-30', count: 2 }
		];
		expect(withinOn(day, slips, MON)).toBe(true);
		expect(withinOn(day, slips, '2026-11-30')).toBe(false);
	});

	// Mon 23 November 2026; the 28th is a Saturday.
	const [FRI, SAT, SUN] = ['2026-11-27', '2026-11-28', '2026-11-29'];
	it('only on some days: none are allowed on the others', () => {
		const ends: Limit = { max: 3, period: 'day', taper: null, days: [5, 6], start: MON };
		expect([openOn(ends, FRI), openOn(ends, SAT)]).toEqual([false, true]);
		// The limit itself is the same all week, so it doesn't "drop" on Mondays.
		expect([roomOn(ends, FRI), roomOn(ends, SAT), limitOn(ends, FRI)]).toEqual([0, 3, 3]);
		expect(nextDrop(ends, SAT)).toBeNull();
		const slips = [{ date: SAT, count: 3 }];
		expect(withinStreak(ends, slips, MON, SUN)).toBe(7);
		expect(brokenOn(ends, [...slips, { date: FRI, count: 1 }], FRI)).toBe('days');
		expect(withinStreak(ends, [...slips, { date: FRI, count: 1 }], MON, SUN)).toBe(2);
	});

	it('a limit a week on some days is broken by one on another day, and stays so that week', () => {
		const ends: Limit = { max: 3, period: 'week', taper: null, days: [5, 6], start: MON };
		const slips = [{ date: '2026-11-25', count: 1 }, { date: SAT, count: 1 }];
		expect([roomOn(ends, FRI), usedIn(ends, slips, SAT)]).toEqual([3, 2]);
		expect([brokenOn(ends, slips, '2026-11-25'), brokenOn(ends, slips, SAT)]).toEqual(['days', null]);
		expect(['2026-11-24', FRI, SUN, '2026-11-30'].map((d) => brokenIn(ends, slips, d))).toEqual([null, 'days', 'days', null]);
		expect(withinStreak(ends, slips, MON, SUN)).toBe(0);
		// Over the number as well: that is said first.
		expect(brokenIn(ends, [...slips, { date: SUN, count: 2 }], SUN)).toBe('max');
	});

	it('only at some hours, by the day as it is lived', () => {
		const by = (hours: Limit['hours'], time: string | null, dayStart?: string) => brokenOn({ max: 3, period: 'day', taper: null, hours, start: MON }, [{ date: MON, count: 1, time }], MON, dayStart);
		const till = { from: null, to: '22:00' };
		expect([by(till, '22:00'), by(till, '22:01'), by(till, null)]).toEqual([null, 'hours', null]);
		// Half past midnight is late the day before when the day starts at 4, and early when it starts at midnight.
		expect([by(till, '00:30', '04:00'), by(till, '00:30')]).toEqual(['hours', null]);
		expect([by({ from: '18:00', to: null }, '17:59'), by({ from: '18:00', to: null }, '18:00'), by({ from: '18:00', to: '22:00' }, '23:00')]).toEqual(['hours', null, 'hours']);
		// Past midnight, whenever the day starts.
		const late = { from: '20:00', to: '02:00' };
		for (const start of ['00:00', '04:00']) expect([by(late, '01:30', start), by(late, '21:00', start), by(late, '02:30', start), by(late, '12:00', start)]).toEqual([null, null, 'hours', 'hours']);
	});

	it('new days or hours count from today, also in the middle of a week, and leave a taper where it was', () => {
		const [wed, fri] = ['2026-12-23', '2026-12-25'];
		const week = changeLimit(null, { max: 5, period: 'week', taper: { by: 1, every: 'week', floor: 0 } }, '2026-12-07');
		expect(limitOn(week, fri)).toBe(3);
		const slips = [{ date: wed, count: 1, time: '23:00' }];
		const early = changeLimit(week, { max: 5, period: 'week', taper: week.taper, hours: { from: null, to: '22:00' } }, fri);
		// Two weeks down already, and still.
		expect([limitOn(early, wed), limitOn(early, fri), limitOn(early, '2026-12-28')]).toEqual([3, 3, 2]);
		expect([brokenOn(early, slips, wed), brokenOn(early, [{ date: fri, count: 1, time: '23:00' }], fri)]).toEqual([null, 'hours']);
		expect(early.earlier).toHaveLength(1);
		// Changed again the same day: one change. Back to what it was: none.
		const ends = changeLimit(early, { max: 5, period: 'week', taper: week.taper, days: [5, 6] }, fri);
		expect(ends.earlier).toEqual(early.earlier);
		expect([ends.hours, limitOn(ends, fri), openOn(ends, wed), openOn(ends, fri)]).toEqual([undefined, 3, true, false]);
		expect(changeLimit(ends, { max: 5, period: 'week', taper: week.taper, days: null, hours: null }, fri)).toEqual(week);
		// A new number starts its taper again.
		expect(limitOn(changeLimit(early, { max: 4, period: 'week', taper: week.taper }, '2026-12-28'), '2026-12-28')).toBe(4);
		// A higher number with new hours: this week's days before today keep theirs.
		const more = changeLimit(week, { max: 6, period: 'week', taper: null, hours: { from: null, to: '22:00' } }, fri);
		expect([brokenOn(more, slips, wed), limitOn(more, fri)]).toEqual([null, 6]);
		// Every day of the week, or no hours, is no rule at all.
		expect(changeLimit(week, { ...week, days: [0, 1, 2, 3, 4, 5, 6], hours: { from: null, to: null } }, fri)).toBe(week);
	});
});

describe('progression', () => {
	it('counts hits at Target or better since the last raise', () => {
		expect(hitsInARow(marks('DDmDD'), null)).toBe(2);
		expect(hitsInARow(marks('DDSDD'), null)).toBe(4);
		expect(hitsInARow(marks('DDDD'), '2026-11-24')).toBe(2);
	});

	it('raises targets and always moves them up', () => {
		expect(raise({ a: 60, b: 8 }, { after: 3, by: 5, unit: 'percent' })).toEqual({ a: 63, b: 9 });
	});

	it('raises by steps: each target by its own field\'s step, in its own unit', () => {
		// Weight steps 2.5 kg, reps step 1: one step is 60 → 62.5 kg and 5 → 6 reps, never 5 → 7.5.
		const steps = { kg: 2.5, reps: 1 };
		expect(raise({ kg: 60, reps: 5 }, { after: 3, by: 1, unit: 'steps' }, steps)).toEqual({ kg: 62.5, reps: 6 });
		expect(raise({ kg: 60, reps: 5 }, { after: 3, by: 2, unit: 'steps' }, steps)).toEqual({ kg: 65, reps: 7 });
		// A target whose field has no step stays as it is.
		expect(raise({ kg: 60, other: 3 }, { after: 3, by: 1, unit: 'steps' }, steps)).toEqual({ kg: 62.5, other: 3 });
		// Old data that says 'amount' is read as steps.
		expect(raise({ reps: 5 }, { after: 3, by: 1, unit: 'amount' as never }, steps)).toEqual({ reps: 6 });
	});
});
