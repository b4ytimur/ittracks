// A Stats change the server can't read, said in a sentence that names the setting, not "Not a stats change".
import type { ZodError } from 'zod';
import { friendlyIssue } from '#lib/forms.ts';

/** What a card's settings are called in a message, by their key. */
const WORDS: Record<string, string> = {
	title: 'The name',
	top: 'The number shown',
	goal: 'The goal',
	goalMax: 'The top of the goal range',
	range: 'The range',
	perLog: 'Each log counts as',
	overTime: 'How the logs combine',
	bucket: 'The bucket',
	split: 'The split',
	rolling: 'The rolling average',
	metrics: 'The fields',
	taskId: 'The Task',
	name: 'The name',
	chart: 'The card type',
	size: 'The size',
	habits: 'The habits',
	tags: 'The tags',
	areas: 'The Areas',
	index: 'The place',
	op: 'The change'
};

/** The first thing wrong with a Stats change, in a sentence that names the setting. */
export function statsProblem(e: ZodError): string {
	const i = e.issues[0];
	if (!i) return 'That change could not be saved.';
	const key = [...i.path].reverse().find((p): p is string => typeof p === 'string') ?? '';
	if (key === 'range') return 'The range needs a date: pick one, or another range.';
	const word = WORDS[key];
	return word ? friendlyIssue({ ...i, path: [word] } as typeof i) : friendlyIssue(i);
}
