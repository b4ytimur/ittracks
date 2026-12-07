// Insights in plain words: what can be asked about, what the address asks, and each answer said without test names,
// with how sure it is, what it is based on and what to keep in mind.
import { describe, expect, it } from 'vitest';
import { changeWords, chanceWords, daysWords, insightMeasures, linkWords, pairFor, readAsk, trendBucket, trendWords, type InsightInput } from './insights';

const input: InsightInput = {
	habits: [
		{ id: 'run', name: 'Run', direction: 'build', archived: false, counts: true },
		{ id: 'read', name: 'Read', direction: 'build', archived: false, counts: true },
		{ id: 'weigh', name: 'Weigh in', direction: 'build', archived: false, counts: false },
		{ id: 'old', name: 'Stretch', direction: 'build', archived: true, counts: true },
		{ id: 'snack', name: 'Late snacks', direction: 'break', archived: false, counts: true }
	],
	tasks: [
		{ id: 'book', name: 'Book', archived: false, logged: 5 },
		{ id: 'bench', name: 'Bench press', archived: false, logged: 3 },
		{ id: 'never', name: 'Never logged', archived: false, logged: 0 },
		{ id: 'gone', name: 'Old Task', archived: true, logged: 2 }
	],
	metrics: [
		{ id: 'pages', taskId: 'book', name: 'Pages', type: 'count', repeats: false },
		{ id: 'note', taskId: 'book', name: 'Note', type: 'text', repeats: false },
		{ id: 'mood', taskId: 'book', name: 'Mood', type: 'choice', repeats: false, scored: true },
		{ id: 'kg', taskId: 'bench', name: 'Weight', type: 'number', repeats: true },
		{ id: 'reps', taskId: 'bench', name: 'Reps', type: 'count', repeats: true },
		{ id: 'x', taskId: 'never', name: 'Minutes', type: 'duration', repeats: false },
		{ id: 'y', taskId: 'gone', name: 'Minutes', type: 'duration', repeats: false }
	]
};
const unit = { unit: 'pages', kind: 'count' as const };
const pct = { unit: '%', kind: 'percent' as const };

describe('what can be asked about', () => {
	const ms = insightMeasures(input);
	it('lists habits done or missed, slips, the fields logged, then what is archived', () => {
		expect(ms.map((m) => [m.key, m.group])).toEqual([
			['all', 'habits'],
			['h:run', 'habits'],
			['h:read', 'habits'],
			['s:snack', 'breaking'],
			['f:pages', 'fields'],
			['f:mood', 'fields'],
			['f:kg', 'fields'],
			['f:reps', 'fields'],
			['h:old', 'archived'],
			['f:y', 'archived']
		]);
	});
	it('leaves out trackers’ done or missed, text fields and Tasks never logged', () => {
		expect(ms.map((m) => m.key)).not.toContain('h:weigh');
		expect(ms.map((m) => m.key)).not.toContain('f:note');
		expect(ms.map((m) => m.key)).not.toContain('f:x');
	});
	it('reads each field the way that makes sense: a set’s best weight, reps added up, a scored choice averaged', () => {
		const spec = (k: string) => ms.find((m) => m.key === k)!.spec;
		expect(spec('f:kg')).toEqual({ source: 'field', fields: ['kg'], measure: 'best', combine: 'max' });
		expect(spec('f:reps')).toEqual({ source: 'field', fields: ['reps'], measure: 'sum', combine: 'sum' });
		expect(spec('f:mood')).toEqual({ source: 'field', fields: ['mood'], measure: 'score', combine: 'avg' });
		expect(spec('h:run')).toEqual({ source: 'outcomes', measure: 'rate', combine: 'avg', habits: ['run'] });
		expect(spec('s:snack')).toEqual({ source: 'slips', measure: 'count', combine: 'sum', habits: ['snack'] });
	});
	it('names archived ones as archived, and a field by its Task', () => {
		expect(ms.find((m) => m.key === 'h:old')!.label).toBe('Stretch (archived)');
		expect(ms.find((m) => m.key === 'f:y')!.label).toBe('Minutes · Old Task (archived)');
		expect(ms.find((m) => m.key === 'f:kg')!.label).toBe('Weight · Bench press (best set)');
	});
	it('offers Every habit only with two habits or more to count', () => {
		expect(insightMeasures({ ...input, habits: input.habits.filter((h) => h.id !== 'read') }).map((m) => m.key)).not.toContain('all');
	});
});

describe('what the address asks', () => {
	const keys = ['h:run', 'h:read', 'f:pages'];
	const ask = (q: string, prefer?: string) => readAsk(new URLSearchParams(q), keys, '2026-12-07', prefer);
	it('fills in what is missing: the trend, the habit preferred or the first, the next one, 90 days', () => {
		expect(ask('')).toEqual({ q: 'trend', a: 'h:run', b: 'h:read', days: 90, at: '', by: 'weekday', lag: 0 });
		expect(ask('', 'f:pages').a).toBe('f:pages');
		expect(ask('a=f:pages&b=f:pages').b).toBe('h:run');
	});
	it('keeps only what it knows, and no date after today', () => {
		expect(ask('q=nope&a=gone&days=12&by=weekend&lag=1&at=2027-01-01')).toEqual({ q: 'trend', a: 'h:run', b: 'h:read', days: 90, at: '', by: 'weekend', lag: 1 });
		expect(ask('q=change&at=2026-11-01&days=365')).toEqual(expect.objectContaining({ q: 'change', at: '2026-11-01', days: 365 }));
	});
	it('compares with something of another kind when no second thing is picked, never Every habit', () => {
		const ms = insightMeasures(input);
		expect(pairFor(ms, 'h:run')).toBe('s:snack');
		expect(pairFor(ms, 'f:pages')).toBe('h:run');
		expect(readAsk(new URLSearchParams('q=link'), ms.map((x) => x.key), '2026-12-07', null, (a) => pairFor(ms, a)).b).toBe('s:snack');
	});
	it('reads a long range per week', () => {
		expect(trendBucket(90)).toBe('day');
		expect(trendBucket(180)).toBe('week');
	});
});

const m = insightMeasures(input);
const pages = m.find((x) => x.key === 'f:pages')!;
const run = m.find((x) => x.key === 'h:run')!;

describe('the answers, in plain words', () => {
	it('says how likely chance is without a p-value', () => {
		expect(chanceWords(0.001)).toBe('Very unlikely to be chance.');
		expect(chanceWords(0.03)).toBe('Unlikely to be chance.');
		expect(chanceWords(0.1)).toMatch(/^Could be chance/);
		expect(chanceWords(0.6)).toBe('Could easily be chance.');
		expect(chanceWords(null)).toMatch(/too little/);
	});
	const trend = (slope: number, p: number, n = 60) => ({
		n,
		bucket: 'day',
		from: '2026-09-09',
		to: '2026-12-07',
		leastSquares: { slope, p },
		mannKendall: { p },
		changePoint: null,
		residualLag1: 0.1,
		reading: 'Pages (pages), …: rising by +0.2 per day (95% CI 0.1 to 0.3, p = 0.001, R² = 0.3).',
		methods: ['ordinary least squares']
	});
	it('a clear trend says which way and by how much, a share in points', () => {
		const t = trendWords(pages, trend(0.25, 0.001), unit, 90);
		expect(t.said).toBe('Pages in Book went up over the last 90 days, by about 0.25 pages a day.');
		expect(t.sure).toBe('Very unlikely to be chance.');
		expect(t.base).toMatch(/^Based on 60 days with a log, /);
		expect(t.mind).toContain('A trend says what happened, not what comes next.');
		expect(t.numbers).toMatch(/R²/);
		expect(t.said).not.toMatch(/p =|Mann|OLS|least squares/);
		expect(trendWords(run, trend(-1.5, 0.001), pct, 90).said).toBe('The share of days Run is done went down over the last 90 days, by about 1.5 points a day.');
	});
	it('no clear trend says level, and that the lean could be chance', () => {
		const t = trendWords(pages, trend(0.1, 0.4, 12), unit, 30);
		expect(t.said).toBe('Pages in Book stayed about level over the last 30 days: no clear rise or fall.');
		expect(t.sure).toBe('The slight lean up (+0.1 pages a day) could easily be chance.');
		expect(t.mind[0]).toMatch(/^12 days with a log is a small sample/);
	});
	it('a series that never moved says so, not that it could be chance; a year gives its years', () => {
		const t = trendWords(pages, { ...trend(0, 1), from: '2025-12-08' }, unit, 365);
		expect(t.sure).toBe('Nothing moved in this range.');
		expect(t.base).toMatch(/2025.* to .*2026/);
	});
	it('says when there is too little to tell, and what would help', () => {
		const t = trendWords(pages, { ...trend(0, 1, 2), leastSquares: null, mannKendall: null }, unit, 30);
		expect(t.empty).toBe(true);
		expect(t.said).toMatch(/^Not enough days with a log to tell \(2\)\. Pick a longer range/);
	});
	it('the days of the week: highest and lowest, and whether they differ by more than chance', () => {
		const g = (label: string, mean: number, pHolm = 0.5) => ({ label, n: 9, mean, vsRest: { pHolm } });
		const r = { n: 63, by: 'weekday', from: '2026-09-09', to: '2026-12-07', groups: [g('Mon', 80), g('Tue', 90, 0.01), g('Sun', 20)], kruskalWallis: { p: 0.01 }, reading: 'r', methods: ['m'] };
		const d = daysWords(run, r, pct);
		expect(d.said).toBe('For the share of days Run is done, Tuesdays come out highest (about 90%) and Sundays lowest (about 20%).');
		expect(d.sure).toBe('The days differ by more than chance would usually give. Tuesdays stand out from the rest.');
		const w = daysWords(run, { ...r, by: 'weekend', groups: [g('Weekday', 70), g('Weekend', 40)], kruskalWallis: { p: 0.3 } }, pct);
		expect(w.said).toBe('For the share of days Run is done, weekdays come out higher (about 70%) than the weekend (about 40%).');
		expect(w.sure).toBe('The difference between the days could easily be chance.');
		// Two groups each against the rest is the same test twice: a clear difference says so once, naming neither.
		const clear = daysWords(run, { ...r, by: 'weekend', groups: [g('Weekday', 70, 0.01), g('Weekend', 40, 0.01)], kruskalWallis: { p: 0.01 } }, pct);
		expect(clear.sure).toBe('The days differ by more than chance would usually give.');
		const two = daysWords(run, { ...r, groups: [g('Mon', 80, 0.01), g('Tue', 90, 0.01), g('Sun', 20)] }, pct);
		expect(two.sure).toBe('The days differ by more than chance would usually give. Mondays and Tuesdays stand out from the rest.');
	});
	it('before and after: the two levels, the difference with its size, and that it isn’t an experiment', () => {
		const base = { bucket: 'day', before: { from: '2026-10-01', to: '2026-10-31', n: 20 }, after: { from: '2026-11-01', to: '2026-12-01', n: 25 }, reading: 'r', methods: ['m'] };
		const two = { a: { mean: 8 }, b: { mean: 12 }, meanDifference: 4, welch: { p: 0.01 }, mannWhitney: { p: 0.02 }, size: 'medium', proportions: null };
		const c = changeWords(pages, { ...base, result: two }, unit, '2026-11-01');
		expect(c.said).toMatch(/^From .+, Pages in Book came to about 12 pages a day, against 8 pages before: \+4 pages\.$/);
		expect(c.sure).toBe('A medium difference. Unlikely to be chance.');
		expect(c.mind.at(-1)).toMatch(/^Before and after isn’t an experiment/);
		const rate = changeWords(run, { ...base, result: { ...two, proportions: { a: 0.5, b: 0.7, difference: 0.2, fisherP: 0.2, size: 'small' } } }, pct, '2026-11-01');
		expect(rate.said).toMatch(/the share of days Run is done came to 70%, against 50% before: 20 points higher\.$/);
		expect(rate.sure).toBe('A small difference. Could easily be chance.');
		const none = changeWords(pages, { ...base, before: { ...base.before, n: 0 }, result: two }, unit, '2026-11-01');
		expect(none.empty).toBe(true);
		expect(none.said).toMatch(/^There is nothing logged before .+ to compare with\. Pick a later date\.$/);
		const same = changeWords(run, { ...base, result: { ...two, proportions: { a: 1, b: 1, difference: 0, fisherP: 1, size: 'negligible' } } }, pct, '2026-11-01');
		expect(same.said).toMatch(/came to 100%, against 100% before: the same\.$/);
		expect(same.sure).toBe('No difference at all.');
	});
	it('a link: which way the second goes on days with more of the first, and that it isn’t a cause', () => {
		const r = (pearson: number | null, direction: 'up' | 'down' | 'none', strength: string, lag = 0) => ({ from: '2026-09-09', to: '2026-12-07', bucket: 'day', lag, result: { n: 40, pearson, p: 0.01, strength, direction }, reading: 'r' });
		expect(linkWords(run, pages, r(0.4, 'up', 'moderate')).said).toBe('On days Run is done, Pages in Book came out higher: a moderate link.');
		expect(linkWords(pages, run, r(-0.2, 'down', 'weak', 1)).said).toBe('On days with more Pages in Book, Run was done less often the day after: a weak link.');
		expect(linkWords(run, pages, r(0.05, 'none', 'none')).said).toBe('No clear link between the share of days Run is done and Pages in Book.');
		expect(linkWords(run, pages, r(0.4, 'up', 'moderate')).mind).toContain('A link alone doesn’t show that one causes the other: something else can move both.');
		expect(linkWords(run, pages, r(null, 'none', 'none')).empty).toBe(true);
		// Enough days, but one side never changes: nothing can move with it.
		expect(linkWords(run, pages, r(null, 'none', 'none')).said).toMatch(/^One of the two is the same every day in this range/);
	});
});
