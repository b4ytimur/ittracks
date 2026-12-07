// Changing a template's Tasks on its page before adding it (changeTasks): new names, Tasks left out with what only
// they hold, and the starting numbers that go with them.
import { describe, expect, it } from 'vitest';
import { changeTasks, templateFile, TEMPLATE_FORMAT, TEMPLATE_VERSION, type TemplateFile } from './template';

const metric = (key: string, name: string) => ({ key, name, type: 'count' });
/** A habit on Bench and Row, Bench holding Warm-up inside it, and Spare for an auto-filled slot to pick from. */
const file = (): TemplateFile =>
	templateFile.parse({
		format: TEMPLATE_FORMAT,
		version: TEMPLATE_VERSION,
		name: 'Strength',
		questions: [
			{ kind: 'number', key: 'reps', label: 'Your reps', default: 8, metrics: ['b1', 'r1'] },
			{ kind: 'number', key: 'warm', label: 'Warm-up reps', default: 5, metrics: ['w1'] }
		],
		habit: {
			name: 'Strength',
			direction: 'build',
			schedule: { kind: 'interval', every: 2, start: '2026-01-01', variantId: 'v1' },
			variants: [
				{
					key: 'v1',
					name: 'Main',
					slots: [
						{ task: 'bench', fillRule: null, targets: { b1: 8 } },
						{ task: 'row', fillRule: null, targets: { r1: 8 } }
					]
				}
			]
		},
		tasks: [
			{ key: 'bench', name: 'Bench', metrics: [metric('b1', 'Reps')], parts: [{ task: 'warm', targets: { w1: 5 } }, { step: 'Set up the bar' }] },
			{ key: 'warm', name: 'Warm-up', metrics: [metric('w1', 'Reps')] },
			{ key: 'row', name: 'Row', metrics: [metric('r1', 'Reps')] },
			{ key: 'spare', name: 'Spare', metrics: [] }
		]
	});

describe('changeTasks', () => {
	it('renames a Task by its key, and keeps the name when the new one is empty', () => {
		const out = changeTasks(file(), { names: { row: '  Cable row ', bench: '   ' } });
		expect(out.tasks.map((t) => t.name)).toEqual(['Bench', 'Warm-up', 'Cable row', 'Spare']);
	});
	it('leaves nothing out and changes nothing when nothing is asked', () => {
		expect(changeTasks(file(), {})).toEqual(file());
		expect(changeTasks(file(), { skip: ['nope'] })).toEqual(file());
	});
	it('takes a Task left out from every Slot, with the Tasks only it holds and their starting numbers', () => {
		const out = changeTasks(file(), { skip: ['bench'] });
		expect(out.tasks.map((t) => t.key)).toEqual(['row', 'spare']);
		expect(out.habit.variants[0].slots.map((s) => s.task)).toEqual(['row']);
		// "Your reps" still sets Row; Warm-up's number goes with it.
		expect(out.questions).toEqual([expect.objectContaining({ key: 'reps', metrics: ['r1'] })]);
	});
	it('takes a Task left out from the Tasks it sits in, and keeps their steps', () => {
		const out = changeTasks(file(), { skip: ['warm'] });
		expect(out.tasks.map((t) => t.key)).toEqual(['bench', 'row', 'spare']);
		expect(out.tasks[0].parts).toEqual([{ step: 'Set up the bar' }]);
	});
	it('keeps a Task a Slot never named unless it is left out itself', () => {
		expect(changeTasks(file(), { skip: ['row'] }).tasks.map((t) => t.key)).toEqual(['bench', 'warm', 'spare']);
		expect(changeTasks(file(), { skip: ['spare'] }).tasks.map((t) => t.key)).toEqual(['bench', 'warm', 'row']);
	});
	it('keeps a Task held inside one left out when something else uses it too', () => {
		const tpl = file();
		tpl.habit.variants[0].slots.push({ task: 'warm', fillRule: null, sets: null, targets: {}, minTargets: {}, stretchTargets: {} });
		expect(changeTasks(tpl, { skip: ['bench'] }).tasks.map((t) => t.key)).toEqual(['warm', 'row', 'spare']);
	});
	it('keeps a Variant whose Tasks are all left out, empty, so its days stay as the page says', () => {
		const out = changeTasks(file(), { skip: ['bench', 'row'] });
		expect(out.habit.variants).toEqual([expect.objectContaining({ key: 'v1', name: 'Main', slots: [] })]);
		expect(out.habit.schedule).toEqual(file().habit.schedule);
	});
	it('never changes the template it was given', () => {
		const tpl = file();
		changeTasks(tpl, { names: { row: 'Other' }, skip: ['bench'] });
		expect(tpl).toEqual(file());
	});
});
