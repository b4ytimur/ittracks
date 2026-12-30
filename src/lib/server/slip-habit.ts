// A habit to break, as its slip form sees it (#lib/slip). Today reads all of its Breaking rows at once and has the same
// from there (loadToday); a habit's own page asks for its one here.
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { habit, slip } from '#lib/server/db/schema.ts';
import { DEFAULT_TRIGGERS } from '#lib/forms.ts';
import { activeOptions } from '#lib/options.ts';
import type { SlipHabit } from '#lib/slip/slip.ts';

const uniq = (words: (string | null)[]) => [...new Set(words.filter((w): w is string => !!w))];

/** What the form asks by the habit's own setup, and offers from the slips before. */
export const slipAsks = (h: Pick<typeof habit.$inferSelect, 'startDate' | 'slipMeans' | 'triggers'>, before: { place: string | null; withWhom: string | null }[]) => ({
	startDate: h.startDate,
	slipMeans: h.slipMeans || null,
	triggers: activeOptions(h.triggers ?? DEFAULT_TRIGGERS).map(({ id, name }) => ({ id, name })),
	places: uniq(before.map((s) => s.place)),
	with: uniq(before.map((s) => s.withWhom))
});

/** Null for a habit no slip can be logged for: one to build or track, an archived or deleted one, one that starts later. */
export function slipHabit(h: typeof habit.$inferSelect | null | undefined, today: string): SlipHabit | null {
	if (!h || h.direction !== 'break' || h.archived || h.deleteAfter || h.startDate > today) return null;
	const before = db.select({ place: slip.place, withWhom: slip.withWhom }).from(slip).where(eq(slip.habitId, h.id)).orderBy(asc(slip.createdAt)).all();
	return { habitId: h.id, name: h.name, limited: !!h.limit, ...slipAsks(h, before) };
}
