// The card builder's words: why a choice isn't offered, the labels that follow the card type, the lines in the card's
// own terms, the number boxes that can't send a card the server refuses, and a refused change said in plain words.
import { describe, expect, it } from 'vitest';
import { bucketLabel, CHART_ABOUT, clampInt, goalOf, notOffered, overSaid, perLogSaid, rangeBeforeSince, sinceReady, splitLabel, topLabel } from './builder-words';
import { statsProblem } from './problem';
import { z } from 'zod';
import { CHARTS, rangeValue, statCard } from './model';
import { copyName } from './boards';

const card = (p: object) => statCard.parse({ id: 'c', ...p });

describe('notOffered: the line under a select for what it leaves out', () => {
	it('says each reason once, naming every choice it leaves out', () => {
		expect(
			notOffered([
				{ label: 'Sum', reason: null },
				{ label: 'Lowest', reason: 'Options and filled-in fields can only be counted' },
				{ label: 'Highest', reason: 'Options and filled-in fields can only be counted' },
				{ label: 'Last', reason: 'Options and filled-in fields can only be counted' },
				{ label: 'Volume', reason: 'No Task here has the fields this measure reads.' }
			])
		).toEqual(['Lowest, Highest and Last aren’t offered. Options and filled-in fields can only be counted.', 'Volume isn’t offered. No Task here has the fields this measure reads.']);
		expect(notOffered([{ label: 'Sum', reason: null }])).toEqual([]);
	});
});

describe('labels that follow the card type', () => {
	it('names the bucket only where the card has one', () => {
		expect(bucketLabel('bars')).toBe('One bar per');
		expect(bucketLabel('goal')).toBe('A goal for each');
		expect(bucketLabel('table')).toBeNull();
		expect(splitLabel('line')).toBe('A line of its own for each');
		expect(splitLabel('records')).toBe('Split by');
	});
	it('shows the number of series only where the card type uses it', () => {
		expect(topLabel(card({ look: { chart: 'tile' } }))).toBeNull();
		expect(topLabel(card({ look: { chart: 'bars' } }))).toBeNull();
		expect(topLabel(card({ split: 'habit', look: { chart: 'bars' } }))).toBe('Bars shown before the rest join Other');
		expect(topLabel(card({ look: { chart: 'sessions' } }))).toBe('Sessions shown');
		expect(topLabel(card({ look: { chart: 'breakdown' }, split: 'habit' }))).toBe('Parts shown before the rest join Other');
		expect(topLabel(card({ split: 'habit', look: { chart: 'table' } }))).toBeNull();
	});
	it('says what every card type draws', () => {
		for (const k of Object.keys(CHARTS)) expect(CHART_ABOUT[k as keyof typeof CHARTS], k).toMatch(/^[A-Z].+\.$/);
	});
});

describe('the lines in the card’s own terms', () => {
	it('says what one log gives', () => {
		expect(perLogSaid('best', { source: 'field', field: 'Reps' })).toBe('Each log gives its best set of Reps.');
		expect(perLogSaid('count', { source: 'cravings' })).toBe('Each craving resisted counts 1.');
		expect(perLogSaid('custom:x', { source: 'task', measure: { name: 'Pages per minute', formula: '[Pages] / [Minutes]' } })).toBe('Each log gives Pages per minute, worked out as [Pages] / [Minutes].');
		expect(perLogSaid('value', { source: 'field' })).toBe('Each log gives the number logged for the field.');
	});
	it('says how the logs combine, by bucket or for the range', () => {
		expect(overSaid(card({ overTime: 'sum', bucket: 'week', look: { chart: 'bars' } }))).toBe('Each week’s numbers are added up.');
		expect(overSaid(card({ overTime: 'avg', bucket: 'auto', look: { chart: 'line' } }))).toBe('Each point’s numbers are averaged.');
		expect(overSaid(card({ overTime: 'max', bucket: 'week', look: { chart: 'tile' } }))).toBe('The range shows its highest number.');
		expect(overSaid(card({ overTime: 'days', look: { chart: 'calendar' } }))).toBe('Each day shows how many days had a log.');
	});
});

describe('number boxes that never send what the server refuses', () => {
	it('keeps Series shown a whole number from 1 to 20, and an empty box leaves it as it was', () => {
		expect(clampInt('', 1, 20)).toBeNull();
		expect(clampInt(null, 1, 20)).toBeNull();
		expect(clampInt('abc', 1, 20)).toBeNull();
		expect(clampInt('0', 1, 20)).toBe(1);
		expect(clampInt('25', 1, 20)).toBe(20);
		expect(clampInt('7.6', 1, 20)).toBe(8);
	});
	it('takes a goal only as a finite number', () => {
		expect(goalOf('')).toBeNull();
		expect(goalOf('1e400')).toBeNull();
		expect(goalOf('12.5')).toBe(12.5);
	});
	it('a cleared since date goes back to the range it had, or the page’s', () => {
		expect(rangeBeforeSince('90d')).toBe('90d');
		expect(rangeBeforeSince(null)).toBe('page');
		expect(rangeBeforeSince('since:2026-01-01')).toBe('page');
	});
	it('keeps a since date only once its year is typed in full', () => {
		expect(sinceReady('0002-03-01')).toBe(false);
		expect(sinceReady('0202-03-01')).toBe(false);
		expect(sinceReady('')).toBe(false);
		expect(sinceReady('2026-03-01')).toBe(true);
		expect(sinceReady('1000-01-01')).toBe(true);
	});
});

describe('statsProblem: a refused change in plain words', () => {
	// The shapes card.save and board.patch read a card and a range with.
	const change = z.object({ card: statCard.optional(), range: rangeValue.optional(), title: z.string().max(60).optional() });
	const said = (raw: unknown) => {
		const r = change.safeParse(raw);
		return r.success ? null : statsProblem(r.error);
	};
	it('names the setting and what it takes, never “Not a stats change”', () => {
		expect(said({ card: { id: 'c', look: { top: 25 } } })).toBe('The number shown must be 20 or less.');
		expect(said({ card: { id: 'c', look: { top: 0 } } })).toBe('The number shown must be 1 or more.');
		expect(said({ card: { id: 'c', range: 'since:' } })).toBe('The range needs a date: pick one, or another range.');
		expect(said({ range: 'since:' })).toBe('The range needs a date: pick one, or another range.');
		expect(said({ card: { id: 'c', title: 'x'.repeat(61) } })).toBe('The name can be 60 characters at most.');
	});
});

describe('copyName: a copied board’s name', () => {
	it('adds “(copy)” and stays within 40 letters', () => {
		expect(copyName('Gym')).toBe('Gym (copy)');
		expect(copyName('x'.repeat(40)).length).toBeLessThanOrEqual(40);
	});
});
