import { expect, it } from 'vitest';
import { z } from 'zod';
import { firstError } from './forms';

const first = (schema: z.ZodTypeAny, v: unknown) => {
	const r = schema.safeParse(v);
	if (r.success) throw new Error('expected a failure');
	return firstError(r.error);
};

it('says what is wrong with which field, in a sentence, instead of the checker’s words', () => {
	expect(first(z.object({ name: z.string().trim().min(1) }), { name: ' ' })).toBe('The name can’t be empty.');
	expect(first(z.object({ restTimerSeconds: z.number().min(5) }), { restTimerSeconds: 2 })).toBe('The pause between rows must be 5 or more.');
	expect(first(z.object({ tags: z.array(z.object({ name: z.string().max(40) })) }), { tags: [{ name: 'x'.repeat(41) }] })).toBe('The name can be 40 characters at most.');
	expect(first(z.object({ unitThing: z.number().max(3) }), { unitThing: 9 })).toBe('Unit Thing must be 3 or less.');
});

it('keeps the words a check wrote itself', () => {
	expect(first(z.object({ rowOne: z.string().trim().min(1, 'One row needs a word') }), { rowOne: '' })).toBe('One row needs a word');
});

it('names a key by its parent where its own name would mislead', () => {
	expect(first(z.object({ progression: z.object({ after: z.number().min(2) }) }), { progression: { after: 1 } })).toBe('How many times in a row before a raise must be 2 or more.');
	expect(first(z.object({ cue: z.object({ after: z.string().max(3) }) }), { cue: { after: 'abcd' } })).toBe('What it comes after can be 3 characters at most.');
});
