// The answers on Insights: what there is to ask about, and each question asked of the statistics the assistant's tools
// use (src/lib/server/core/statistics.ts and analysis.ts), put in plain words (src/lib/stats/insights.ts). Read only.
import { cardOf, correlation } from '#lib/server/core/analysis.ts';
import { statsCompare, statsGroups, statsTrend } from '#lib/server/core/statistics.ts';
import { ctxFor, getStats } from '#lib/server/stats.ts';
import { habitTasks } from '#lib/stats/auto.ts';
import { partsUsed, unitOf, type Prepared } from '#lib/stats/engine.ts';
import { counts } from '#lib/engine/scoring.ts';
import { changeWords, daysWords, insightMeasures, linkWords, trendBucket, trendWords, type Answer, type Ask, type InsightMeasure, type Unit } from '#lib/stats/insights.ts';
import type { Actor } from '#lib/server/core/actor.ts';

/** What there is to ask about, from the logs as the statistics read them. */
export function measuresOf(P: Prepared): InsightMeasure[] {
	// A Task only archived habits use is archived as far as asking goes: its fields sit with them.
	const live = new Set(P.ds.habits.filter((h) => !h.archived).flatMap((h) => habitTasks(P, h.id).map((t) => t.id)));
	const usedBefore = new Set(P.ds.habits.filter((h) => h.archived).flatMap((h) => habitTasks(P, h.id).map((t) => t.id)));
	return insightMeasures({
		habits: P.ds.habits.map((h) => ({ id: h.id, name: h.name, direction: h.direction, archived: h.archived, counts: counts(h) })),
		tasks: P.ds.tasks.map((t) => ({ id: t.id, name: t.name, archived: t.archived || (usedBefore.has(t.id) && !live.has(t.id)), logged: (P.logsByTask.get(t.id) ?? []).length })),
		metrics: P.ds.metrics.map((m) => ({ id: m.id, taskId: m.taskId, name: m.name, type: m.type, repeats: m.repeats, scored: m.type === 'choice' && !!m.scores && Object.keys(m.scores).length > 0, parts: partsUsed(P, m) }))
	});
}

/** On a habit's own tab, its own measure comes first: done or missed, its slips, or the first field it logs. */
export function preferFor(P: Prepared, measures: InsightMeasure[], habitId: string | null): string | null {
	if (!habitId) return null;
	const own = measures.find((m) => m.habitId === habitId);
	if (own) return own.key;
	const tasks = new Set(habitTasks(P, habitId).map((t) => t.id));
	return measures.find((m) => m.taskId && tasks.has(m.taskId))?.key ?? null;
}

/** The answer to what was asked, in words; null while the question still needs something (a date). */
export function answer(actor: Actor, P: Prepared, measures: InsightMeasure[], ask: Ask, today: string): Answer | null {
	const a = measures.find((m) => m.key === ask.a);
	if (!a) return null;
	const stats = getStats(actor.accountId);
	const unit = (m: InsightMeasure): Unit => {
		const u = unitOf(cardOf(actor, P, m.spec), P, ctxFor(today, stats));
		return { unit: u.unit, kind: u.kind };
	};
	switch (ask.q) {
		case 'trend':
			return trendWords(a, statsTrend(actor, { measure: a.spec, bucket: trendBucket(ask.days), days: ask.days }), unit(a), ask.days);
		case 'days':
			return daysWords(a, statsGroups(actor, { measure: a.spec, by: ask.by, days: ask.days }), unit(a));
		case 'change':
			return ask.at ? changeWords(a, statsCompare(actor, { measure: a.spec, at: ask.at, bucket: 'day' }), unit(a), ask.at) : null;
		case 'link': {
			const b = measures.find((m) => m.key === ask.b);
			return b ? linkWords(a, b, correlation(actor, { a: a.spec, b: b.spec, bucket: 'day', days: ask.days, lag: ask.lag, includePairs: true })) : null;
		}
	}
}

