// A Task's fields as a type of its own, and back: nothing a new Task needs is lost on the way.
import { describe, expect, it } from 'vitest';
import {
	cleanType,
	copyName,
	fieldsSaid,
	fixedType,
	freshFields,
	metricsFromType,
	newTypeField,
	optionsFromText,
	taskTypeSchema,
	typeFieldsProblem,
	typeFromTask,
	typeKeyFor,
	typeNamed,
	typeSaveTarget,
	type TaskType
} from './task-types';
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

describe('types of one’s own, by name', () => {
	const packs = [{ name: 'Gym', types: [{ key: 'strength' }] }];
	const types = [
		{ key: 'strength', name: 'Strength' },
		{ key: 'user-swim', name: 'Swim' },
		{ key: 'count', name: 'Count' }
	];
	const fixed = (k: string) => fixedType(k, packs);

	it('finds a name in any case, never the type being renamed', () => {
		expect(typeNamed(' swim ', types)?.key).toBe('user-swim');
		expect(typeNamed('Swim', types, 'user-swim')).toBeNull();
		expect(typeNamed('', types)).toBeNull();
	});

	it('names a copy so no two types share a name', () => {
		expect(copyName('Strength', types)).toBe('Strength (copy)');
		expect(copyName('Strength', [...types, { key: 'user-strength-copy', name: 'strength (COPY)' }])).toBe('Strength (copy 2)');
		expect(copyName('x'.repeat(40), types).length).toBeLessThanOrEqual(40);
	});

	it('says why a pack’s type and a plain one keep their fields', () => {
		expect(fixed('strength')).toBe('comes with the Gym pack');
		expect(fixed('count')).toBe('is always there');
		expect(fixed('user-swim')).toBeNull();
	});

	it('saves over one’s own of that name, and refuses a pack’s or a plain one’s', () => {
		expect(typeSaveTarget('swim', null, types, fixed)).toEqual({ key: 'user-swim', replaces: 'user-swim' });
		expect(typeSaveTarget('STRENGTH', null, types, fixed)).toEqual({ error: expect.stringMatching(/^Strength comes with the Gym pack.*Strength \(copy\)/) });
		expect(typeSaveTarget('Count', null, types, fixed)).toEqual({ error: expect.stringMatching(/^Count is always there/) });
		expect(typeSaveTarget('Run', null, types, fixed)).toEqual({ key: 'user-run', replaces: null });
	});

	it('replaces the one picked, but never takes another type’s name while doing it', () => {
		const two = [...types, { key: 'user-run', name: 'Run' }];
		expect(typeSaveTarget('Laps', 'user-swim', two, fixed)).toEqual({ key: 'user-swim', replaces: 'user-swim' });
		expect(typeSaveTarget('Run', 'user-swim', two, fixed)).toEqual({ error: 'Another type is called Run: give this one a name of its own.' });
		// A pack's type isn't one to replace: the fields go to a new type of that name.
		expect(typeSaveTarget('Pull', 'strength', two, fixed)).toEqual({ key: 'user-pull', replaces: null });
	});
});

describe('a type’s fields, changed in Settings', () => {
	it('says what stops them from saving', () => {
		expect(typeFieldsProblem([newTypeField('Minutes', 'duration')])).toBe('');
		expect(typeFieldsProblem([newTypeField(' ', 'number')])).toMatch(/Name every field/);
		expect(typeFieldsProblem([newTypeField('Pages', 'count'), newTypeField('pages', 'number')])).toMatch(/Two fields are called pages/);
		expect(typeFieldsProblem([{ ...newTypeField('Feel', 'choice'), choices: [{ name: 'Easy' }] }])).toMatch(/Feel is a Choice: give it two options/);
		expect(typeFieldsProblem([{ ...newTypeField('Feel', 'choice'), choices: [{ name: 'Easy' }, { name: 'Hard' }] }])).toBe('');
	});

	it('starts a field with a minute for a duration and no unit otherwise', () => {
		expect(newTypeField(' Time ', 'duration')).toEqual({ name: 'Time', type: 'duration', unit: 'min', repeats: false, step: null });
		expect(newTypeField('Mood', 'choice').unit).toBe('');
	});

	it('reads options typed with commas, each once, keeping numbers by name', () => {
		expect(optionsFromText(' Easy, hard ,, Easy,Okay')).toEqual([{ name: 'Easy' }, { name: 'hard' }, { name: 'Okay' }]);
		expect(optionsFromText('Easy, Hard', [{ name: 'hard', score: 3 }])).toEqual([{ name: 'Easy' }, { name: 'Hard', score: 3 }]);
		const t: TaskType = { key: 'user-x', name: 'X', description: '', restTimerEnabled: false, metrics: [{ ...newTypeField('Feel', 'choice'), choices: optionsFromText('A, B') }] };
		expect(taskTypeSchema.safeParse(t).success).toBe(true);
	});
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
