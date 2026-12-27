// The time of a log by the parts it went to (Anki, Vocabulary), as Stats reads it: a time field split by its Choice.
import { describe, expect, it } from 'vitest';
import { timeByPart, type DsMetric } from './engine';

const what = {
	id: 'what',
	taskId: 't',
	name: 'What',
	type: 'choice',
	unit: null,
	repeats: false,
	several: true,
	choices: [
		{ id: 'a', name: 'Anki' },
		{ id: 'v', name: 'Vocabulary' },
		{ id: 'old', name: 'anki', archived: true }
	]
} as unknown as DsMetric;
const said = (row: Record<string, unknown>, time: number, c: DsMetric | null = what) => Object.fromEntries(timeByPart(c, row, time).map((x) => [x.series.label, x.value]));

describe('one log’s time by its parts', () => {
	it('gives each part its own, and says what none of them had', () => {
		expect(said({ what: 'a', _split: { what: { a: 20, v: 10.5 } } }, 45)).toEqual({ Anki: 20, Vocabulary: 10.5, 'Not split': 14.5 });
		expect(said({ what: 'a', _split: { what: { a: 25, v: 20 } } }, 45)).toEqual({ Anki: 25, Vocabulary: 20 });
	});
	it('counts an archived option with the one of its name now', () => {
		expect(said({ _split: { what: { a: 5, old: 10 } } }, 15)).toEqual({ Anki: 15 });
	});
	it('gives a log of one option, from before it could pick several, all to that one', () => {
		expect(said({ what: 'v' }, 30)).toEqual({ Vocabulary: 30 });
	});
	it('takes a part picked with no time as it is on the log: not split', () => {
		expect(said({ what: 'v', _split: { what: { v: 0 } } }, 30)).toEqual({ 'Not split': 30 });
		expect(said({}, 30)).toEqual({ 'Not split': 30 });
		expect(said({}, 0)).toEqual({ 'Not split': 0 });
		expect(said({}, 30, null)).toEqual({ 'Not split': 30 });
	});
});
