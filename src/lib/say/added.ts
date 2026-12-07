// What adding a template says in the band, in one sentence: what it added and what it made or used.

export interface AddedCounts {
	name: string;
	/** New Tasks it made. */
	created: number;
	/** Tasks of yours it used. */
	reused: number;
	/** Habits inside it. */
	inside: number;
	/** Starter packs it brought, by name. */
	packs?: string[];
}

/** "Added Push Pull Legs and the 3 habits inside it, with 5 new Tasks and 2 of your Tasks. It brought the Gym pack." */
export function addedLine(a: AddedCounts): string {
	const inside = a.inside ? ` and the ${a.inside === 1 ? 'habit' : `${a.inside} habits`} inside it` : '';
	const made = a.created ? `${a.created} new ${a.created === 1 ? 'Task' : 'Tasks'}` : '';
	const used = a.reused ? `${a.reused} of your Tasks` : '';
	const tasks = [made, used].filter(Boolean).join(' and ');
	const packs = a.packs?.length ? ` It brought the ${a.packs.join(' and ')} ${a.packs.length === 1 ? 'pack' : 'packs'}.` : '';
	return `Added ${a.name}${inside}${tasks ? `, with ${tasks}` : ''}.${packs}`;
}
