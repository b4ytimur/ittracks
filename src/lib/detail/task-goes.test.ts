// A Task's figures and its small picture, read from the charts of what it logged.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import type { CardResult } from '#lib/stats/engine.ts';
import { makeCard, type StatCard } from '#lib/stats/model.ts';
import TaskGoes from './TaskGoes.svelte';
import { chartName, lastFigure, taskGoes } from './task-goes';

const item = (chart: string, title: string, r: Partial<CardResult>) => ({
	card: makeCard({ title, look: { chart: chart as StatCard['look']['chart'] } }),
	result: { chart, unit: '', kind: 'number', empty: false, total: null, buckets: [], series: [], ...r } as unknown as CardResult
});
const over = (...points: [string, number | null][]) => ({ buckets: points.map(([label]) => ({ key: label, label, from: '', to: '' })), series: [{ key: 'all', label: '', values: points.map(([, v]) => v), total: null }] });
const session = (text: string) => ({ sessions: [{ date: '2026-12-24', occId: 'o', habit: 'Gym', task: 'Bench press', instead: null, text, met: 1 }] });

describe('the last time as a figure', () => {
	it.each([
		['70 kg × 8, 8, 8', '70 kg', 'last time, 8, 8 and 8'],
		['70 kg × 8', '70 kg', 'last time, 8'],
		['65 s, 60 s, 55 s', '65 s', 'last time, then 60 s and 55 s'],
		['12', '12', 'last time'],
		// Too long for a figure in full: its weight is one.
		['62.5 kg × 8, 60 kg × 6', '62.5 kg', 'last time, 8, then 60 kg × 6'],
		['62.5 kg × 8, 8 · 60 kg × 6', '62.5 kg', 'last time, 8, then 8 · 60 kg × 6'],
		['12 kg × 10, 12 kg × 10 ↓ 10 kg × 8', '12 kg', 'last time, 10, then 12 kg × 10 ↓ 10 kg × 8'],
		['60 kg × 8, 8 to failure', '60 kg', 'last time, 8 and 8 to failure']
	])('%s', (text, value, name) => expect(lastFigure(text)).toEqual({ value, name }));
	it('is none where it would be a sentence', () => {
		expect(lastFigure('60 kg × 8, 62.5 kg × 6')).toEqual({ value: '60 kg × 8', name: 'last time, then 62.5 kg × 6' });
		expect(lastFigure('Chapter three, slowly')).toBeNull();
		expect(lastFigure('warm-up 100 kg × 8')).toBeNull();
		expect(lastFigure('')).toBeNull();
	});
});

describe('how a Task goes', () => {
	it('says the last time and the best, over a mark for each time', () => {
		const g = taskGoes(
			[
				item('line', 'Bench press: estimated 1RM', { unit: 'kg', ...over(['Dec 16', 82.33], ['Dec 20', null], ['Dec 24', 88.67]) }),
				item('bars', 'Bench press: volume per week', { unit: 'kg', ...over(['Dec 14', 3115], ['Dec 21', 1680]) }),
				item('records', 'Bench press: records', { records: [{ label: 'Best estimated 1RM', value: 90, unit: 'kg', kind: 'number', date: null }] as CardResult['records'] }),
				item('sessions', 'Bench press: recent sessions', session('70 kg × 8, 8, 8'))
			],
			'Bench press'
		)!;
		expect(g.figures).toEqual([
			{ value: '70 kg', name: 'last time, 8, 8 and 8' },
			{ value: '90 kg', name: 'best estimated 1RM' }
		]);
		expect(g.picture).toMatchObject({ kind: 'line', name: 'estimated 1RM', says: 'Estimated 1RM: from 82.3 kg on Dec 16 to 88.7 kg on Dec 24' });
		expect(g.picture!.points).toHaveLength(2);
		const b = (render as (c: unknown, o: unknown) => { body: string })(TaskGoes, { props: g }).body;
		expect(b.match(/<circle/g)).toHaveLength(2);
		expect(b).toContain('role="img" aria-label="Estimated 1RM: from 82.3 kg');
		expect(b).not.toContain('NaN');
	});
	it('without records says the highest of the time its chart covers', () => {
		const g = taskGoes([item('line', 'Pull-up: reps, best set', over(['Dec 1', 9], ['Dec 9', 7])), item('sessions', 'Pull-up: recent sessions', session('7, 6'))], 'Pull-up')!;
		expect(g.figures.map((f) => `${f.value} ${f.name}`)).toEqual(['7 last time, then 6', '9 highest in 90 days']);
	});
	it('leaves a warm-up out of the last time', () => {
		const last = { sessions: [{ ...session('warm-up 100 kg × 8, 60 kg × 8, 60 kg × 8').sessions[0], counted: '60 kg × 8, 8' }] };
		const g = taskGoes([item('line', 'Row: estimated 1RM', { unit: 'kg', ...over(['Dec 1', 76]) }), item('sessions', 'Row: recent sessions', last)], 'Row')!;
		expect(g.figures[0]).toEqual({ value: '60 kg', name: 'last time, 8 and 8' });
	});
	it("says its chart's number by the chart's name where the log says more than a figure holds", () => {
		const g = taskGoes([item('line', 'Row: weight, best set', { unit: 'kg', ...over(['Dec 1', 60], ['Dec 9', 62.5]) }), item('sessions', 'Row: recent sessions', session('62.5 kg · 8, 62.5 kg · 7'))], 'Row')!;
		expect(g.figures.map((f) => `${f.value} ${f.name}`)).toEqual(['62.5 kg latest weight, best set', '62.5 kg highest in 90 days']);
	});
	it('takes its own numbers where it is logged once, and starts its bars at the first week with something', () => {
		const g = taskGoes(
			[
				item('tile', 'Study time this week', { total: 140, unit: 'min', kind: 'duration' }),
				item('bars', 'Spanish: study time per week', { unit: 'min', kind: 'duration', ...over(['Nov 23', 0], ['Nov 30', 0], ['Dec 7', 60], ['Dec 14', 0], ['Dec 21', 140]) }),
				item('tile', 'New words so far', { total: 222 }),
				item('tile', 'A third one', { total: 1 })
			],
			'Spanish'
		)!;
		expect(g.figures.map((f) => `${f.value} ${f.name}`)).toEqual(['2 h 20 min study time this week', '222 new words so far']);
		expect(g.picture!.points.map((p) => p.label)).toEqual(['Dec 7', 'Dec 14', 'Dec 21']);
		expect(g.picture!.says).toBe('Study time per week: week by week, from 1 h on Dec 7 to 2 h 20 min on Dec 21');
		expect((render as (c: unknown, o: unknown) => { body: string })(TaskGoes, { props: g }).body).toContain('data-long');
	});
	it('is nothing with nothing to say, and no picture of one point', () => {
		expect(taskGoes([], 'Water')).toBeNull();
		expect(taskGoes([item('breakdown', 'Mood: how it felt', {}), item('tile', 'Water so far', { empty: true, total: 4 })], 'Mood')).toBeNull();
		expect(taskGoes([item('line', 'Row: pace', over(['Dec 1', 4]))], 'Row')).toBeNull();
		expect(taskGoes([item('line', 'Row: pace', over(['Dec 1', 4]))], 'Row')?.picture ?? null).toBeNull();
	});
	it('names a chart without the Task it is on', () => {
		expect(chartName('Bench press: volume per week', 'Bench press')).toBe('Volume per week');
		expect(chartName('Study time this week', 'Spanish')).toBe('Study time this week');
	});
});
