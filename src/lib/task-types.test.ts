// A Task's fields as a type of its own, and back: nothing a new Task needs is lost on the way.
import { describe, expect, it } from 'vitest';
import { cleanType, fieldsSaid, freshFields, metricsFromType, taskTypeSchema, typeFromTask, typeKeyFor, type TaskType } from './task-types';
import { noteDefaults, type MetricForm } from './forms';
import { STARTER } from './units';

const field = (over: Partial<MetricForm>): MetricForm => ({
	id: crypto.randomUUID(),
	name: 'Field',
	type: 'number',
	unit: '',
	repeats: false,
	choices: [],
	prefill: 'last',
	step: null,
	required: false,
	quick: true,
	...noteDefaults(),
	...over
});

describe('a type from a Task', () => {
	const a = crypto.randomUUID();
	const b = crypto.randomUUID();
	const task = {
		restTimerEnabled: true,
		rowOne: 'lap',
		rowMany: '',
		betweenName: 'Breathe',
		metrics: [
			field({ name: 'Feel', type: 'choice', choices: [{ id: a, name: 'Easy' }, { id: b, name: 'Hard' }, { id: crypto.randomUUID(), name: ' ' }], scores: { [a]: 1, [b]: 3 } }),
			field({ name: 'Notes', type: 'text', long: true, starter: '## Today', prompts: ['What went well?'], promptOrder: 'random', prefill: 'blank', quick: false }),
			field({ name: 'Minutes', type: 'duration', unit: 'min', repeats: true, step: 5, required: true, better: 'less' })
		]
	};

	it('keeps options with their numbers, prompts, starter text and what differs from a new field', () => {
		const t = typeFromTask(' Swim ', task);
		expect(taskTypeSchema.omit({ key: true, description: true }).safeParse(t).success).toBe(true);
		expect(t.name).toBe('Swim');
		expect(t.metrics[0].choices).toEqual([{ name: 'Easy', score: 1 }, { name: 'Hard', score: 3 }]);
		expect(t.metrics[1]).toMatchObject({ long: true, starter: '## Today', prompts: ['What went well?'], promptOrder: 'random', quick: false });
		// Blank is a long text's usual start, so it isn't kept as its own.
		expect(t.metrics[1]).not.toHaveProperty('prefill');
		expect(t.metrics[2]).toMatchObject({ repeats: true, step: 5, required: true, better: 'less' });
	});

	it('never keeps an empty word', () => {
		expect(typeFromTask('Swim', task).words).toEqual({ rowOne: 'lap', rowMany: 'entries', betweenName: 'Breathe' });
	});

	it('starts a new Task with the same fields, under new ids, each option keeping its number', () => {
		const type: TaskType = { ...typeFromTask('Swim', task), key: 'user-swim', description: '' };
		const [feel, notes, minutes] = metricsFromType(type, STARTER);
		expect(feel.choices.map((c) => c.name)).toEqual(['Easy', 'Hard']);
		expect(feel.choices.map((c) => c.id)).not.toContain(a);
		expect(Object.values(feel.scores)).toEqual([1, 3]);
		expect(feel.scores[feel.choices[1].id]).toBe(3);
		expect(notes).toMatchObject({ long: true, starter: '## Today', prompts: ['What went well?'], promptOrder: 'random', prefill: 'blank', quick: false });
		expect(minutes).toMatchObject({ required: true, better: 'less', step: 5 });
	});

	it('says its fields when it says nothing of its own', () => {
		expect(fieldsSaid(typeFromTask('Swim', task))).toBe('Feel, Notes, Minutes');
		expect(fieldsSaid({ metrics: [] })).toBe('Just done');
	});
});

describe('the key of a type of one’s own', () => {
	const own = [{ key: 'user-swim', name: 'Swim' }];

	it('stays with its name, in any case, so saving again replaces it', () => {
		expect(typeKeyFor('swim', own)).toBe('user-swim');
	});

	it('is made from letters in any script, so two names never meet on an empty key', () => {
		const a = typeKeyFor('Плавание', own);
		const b = typeKeyFor('Бег', [...own, { key: a, name: 'Плавание' }]);
		const c = typeKeyFor('水泳', own);
		expect(new Set([a, b, c, 'user-swim']).size).toBe(4);
		expect(a).not.toBe('user--');
	});

	it('gets a number when another name comes out the same', () => {
		expect(typeKeyFor('Swim!', own)).toBe('user-swim-2');
		expect(typeKeyFor('!!!', [])).toBe('user-type');
	});
});

it('mends a type stored with an empty word, so it can be saved again', () => {
	const t: TaskType = { key: 'user-x', name: 'X', description: '', restTimerEnabled: false, words: { rowOne: '', rowMany: 'sets', betweenName: ' ' }, metrics: [] };
	expect(cleanType(t).words).toEqual({ rowOne: 'entry', rowMany: 'sets', betweenName: 'Pause' });
	expect(taskTypeSchema.safeParse(cleanType(t)).success).toBe(true);
	const fine: TaskType = { ...t, words: { rowOne: 'set', rowMany: 'sets', betweenName: 'Rest' } };
	expect(cleanType(fine)).toBe(fine);
});

it('copies fields under new ids, each option keeping its number', () => {
	const o = crypto.randomUUID();
	const m = field({ type: 'choice', choices: [{ id: o, name: 'Yes' }], scores: { [o]: 1, gone: 2 } });
	const [c] = freshFields([m]);
	expect(c.id).not.toBe(m.id);
	expect(c.choices[0]).toMatchObject({ name: 'Yes' });
	expect(c.choices[0].id).not.toBe(o);
	expect(c.scores).toEqual({ [c.choices[0].id]: 1 });
	// The original is left as it was.
	expect(m.choices[0].id).toBe(o);
});
