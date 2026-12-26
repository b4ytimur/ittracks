// Insights: one question of your logs at a time, read from the address (so a link opens the same one), answered with
// the statistics the assistant's tools use, in plain words (answer.ts). It only reads: nothing here changes a log, a
// board or a setting.
import { ActionError } from '#lib/server/core/actor.ts';
import { pageActor } from '#lib/server/core/http.ts';
import { preparedFor } from '#lib/server/core/read.ts';
import { pairFor, readAsk, type Answer } from '#lib/stats/insights.ts';
import { answer, measuresOf, preferFor } from './answer';
import type { PageServerLoad } from './$types';
import { lockable } from '#lib/server/withhold.ts';

export const load: PageServerLoad = lockable(({ locals, cookies, url }) => {
	const actor = pageActor(locals, cookies.get('tz'));
	const P = preparedFor(actor);
	const today = P.ds.today;
	const measures = measuresOf(P);
	// Opened from a habit's Stats tab, it asks about that habit and goes back there.
	const habitId = url.searchParams.get('habit');
	const habit = habitId ? P.habits.get(habitId) : undefined;
	const ask = readAsk(url.searchParams, measures.map((m) => m.key), today, preferFor(P, measures, habit?.id ?? null), (a) => pairFor(measures, a));
	let said: Answer | null = null;
	let problem = '';
	try {
		said = answer(actor, P, measures, ask, today);
	} catch (e) {
		// A question the statistics refuse says why, where the answer would be.
		if (!(e instanceof ActionError)) throw e;
		problem = e.message;
	}
	return {
		today,
		habit: habit ? { id: habit.id, name: habit.name } : null,
		measures: measures.map(({ key, label, group }) => ({ key, label, group })),
		ask,
		answer: said,
		problem
	};
});
