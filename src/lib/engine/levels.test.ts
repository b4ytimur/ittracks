import { describe, expect, it } from 'vitest';
import { numbersAt, ownsMinimum, placesAt, setsAt, type LevelGoals } from './levels';

const goals = (g: Partial<LevelGoals> = {}): LevelGoals => ({ sets: 3, targets: { reps: 10, kg: 60 }, minTargets: null, stretchTargets: null, ...g });
const place = (path: string, g: Partial<LevelGoals> = {}) => ({ path, ...goals(g) });
const noTicks = () => false;

describe('a level as a plan', () => {
	it('asks for its own sets, else the Target sets', () => {
		const g = goals({ minSets: 1, stretchSets: 4 });
		expect([setsAt(g, 'minimum'), setsAt(g, 'target'), setsAt(g, null), setsAt(g, 'stretch')]).toEqual([1, 3, 3, 4]);
		expect(setsAt(goals(), 'minimum')).toBe(3);
	});

	it("takes a field's level number, and at a Minimum with numbers of its own only those", () => {
		expect(numbersAt(goals({ minTargets: { reps: 5 } }), 'minimum')).toEqual({ reps: 5 });
		// Same as last's fallback keeps the rest at their Target.
		expect(numbersAt(goals({ minTargets: { reps: 5 } }), 'minimum', false)).toEqual({ reps: 5, kg: 60 });
		// In the Minimum by its sets alone: the Target's numbers, fewer times.
		expect(numbersAt(goals({ minSets: 1 }), 'minimum')).toEqual({ reps: 10, kg: 60 });
		expect(numbersAt(goals({ stretchTargets: { reps: 12 } }), 'stretch')).toEqual({ reps: 12, kg: 60 });
	});

	it('gives the Minimum something of its own by a number or a count of sets', () => {
		expect(ownsMinimum(goals())).toBe(false);
		expect(ownsMinimum(goals({ minTargets: {} }))).toBe(false);
		expect(ownsMinimum(goals({ minTargets: { reps: 5 } }))).toBe(true);
		expect(ownsMinimum(goals({ minSets: 1 }))).toBe(true);
	});
});

describe('the places a level holds', () => {
	const plan = [place('cat'), place('bridge', { minSets: 1 }), place('plank'), place('dog', { minTargets: { reps: 8 } })];

	it('Target and Stretch hold every place', () => {
		expect([...placesAt(plan, 'target', noTicks)]).toEqual(['cat', 'bridge', 'plank', 'dog']);
		expect([...placesAt(plan, 'stretch', noTicks)]).toEqual(['cat', 'bridge', 'plank', 'dog']);
	});

	it('the Minimum holds the places given a Minimum, and Yes or no ticks', () => {
		expect([...placesAt(plan, 'minimum', noTicks)]).toEqual(['bridge', 'dog']);
		expect([...placesAt(plan, 'minimum', (p) => p.path === 'plank')]).toEqual(['bridge', 'plank', 'dog']);
	});

	it('with no Minimum anywhere, the Minimum is the whole plan', () => {
		const label = [place('cat'), place('plank')];
		expect([...placesAt(label, 'minimum', noTicks)]).toEqual(['cat', 'plank']);
	});

	it('holds a Task whose parts have a Minimum, with those parts in each round, and nothing under one left out', () => {
		const circuit = [
			place('c', { sets: 2, targets: null }),
			place('c#1/a', { minTargets: { reps: 5 } }),
			place('c#1/b'),
			place('c#2/a', { minTargets: { reps: 5 } }),
			place('c#2/b'),
			place('row'),
			place('row/step', { targets: null })
		];
		// The step inside the Row is a tick, but the Row isn't in the Minimum, so neither is its step.
		expect([...placesAt(circuit, 'minimum', (p) => p.path === 'row/step')]).toEqual(['c', 'c#1/a', 'c#2/a']);
	});
});

describe('a Slot that says which levels it is part of', () => {
	const at = (plan: ReturnType<typeof place>[], level: Parameters<typeof placesAt>[1]) => [...placesAt(plan, level, noTicks)];

	it('from the Minimum: on a Minimum day at its Target numbers, without numbers of its own', () => {
		const plan = [place('cat', { fromLevel: 'minimum' }), place('bridge'), place('plank')];
		expect(at(plan, 'minimum')).toEqual(['cat']);
		expect(numbersAt(plan[0], 'minimum')).toEqual({ reps: 10, kg: 60 });
		expect(at(plan, 'target')).toEqual(['cat', 'bridge', 'plank']);
	});

	it('marks and Minimum numbers name the Minimum together', () => {
		const plan = [place('cat', { fromLevel: 'minimum' }), place('bridge', { minSets: 1 }), place('plank')];
		expect(at(plan, 'minimum')).toEqual(['cat', 'bridge']);
	});

	it('from the Target: never on a Minimum day, even when no Task names the Minimum', () => {
		const plan = [place('cat'), place('bridge', { fromLevel: 'target' }), place('plank')];
		expect(at(plan, 'minimum')).toEqual(['cat', 'plank']);
		expect(at(plan, null)).toEqual(['cat', 'bridge', 'plank']);
	});

	it('from Stretch: an extra only a Stretch day holds, with what is inside it', () => {
		const plan = [place('cat'), place('extra', { fromLevel: 'stretch' }), { path: 'extra/a', ...goals() }, place('plank', { minSets: 1 })];
		expect(at(plan, 'stretch')).toEqual(['cat', 'extra', 'extra/a', 'plank']);
		expect(at(plan, 'target')).toEqual(['cat', 'plank']);
		expect(at(plan, null)).toEqual(['cat', 'plank']);
		expect(at(plan, 'minimum')).toEqual(['plank']);
	});
});
