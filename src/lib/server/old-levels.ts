// Once, after the level of a log came to follow what it holds (progress.ts levelReached): logs from before that, made by
// a link, an AI tool or a +1, can still say Target when their numbers reach only the Minimum, and Stats by level counts
// them so. They are put right one time, after a copy of the whole database is kept, and listed on Today until the person
// has looked at them, with the way back.
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from './db';
import { appValue, entry, habit, occurrence } from './db/schema';
import { levelReached, shortOfTarget } from './progress';
import { worksOut } from './worked-out';

/** Its row says the pass was made, and holds what it changed for whom, until they have looked at it. */
const KEY = 'old-levels';
type Changed = Record<string, string[]>;

const read = (): Changed | null => {
	const row = db.select().from(appValue).where(eq(appValue.key, KEY)).get();
	return row ? (JSON.parse(row.value) as Changed) : null;
};
const write = (c: Changed) => db.insert(appValue).values({ key: KEY, value: JSON.stringify(c) }).onConflictDoUpdate({ target: appValue.key, set: { value: JSON.stringify(c) } }).run();

/** The finished logs that say Target and reach only the Minimum, by account. A habit whose Minimum doesn't count is left as it is. */
export function findOldLevels(): Changed {
	const rows = db
		.selectDistinct({ id: occurrence.id, accountId: habit.accountId, levels: habit.levels })
		.from(occurrence)
		.innerJoin(habit, eq(occurrence.habitId, habit.id))
		.innerJoin(entry, eq(entry.occurrenceId, occurrence.id))
		.where(and(eq(occurrence.status, 'done'), isNull(occurrence.level), eq(habit.direction, 'build'), eq(habit.minimumCounts, true)))
		.all()
		.filter((r) => r.levels?.enabled);
	const short = shortOfTarget(rows.map((r) => r.id));
	const out: Changed = {};
	for (const r of rows) if (short.has(r.id) && levelReached(r.id) === 'minimum') (out[r.accountId] ??= []).push(r.id);
	return out;
}

function setLevel(ids: string[], from: 'minimum' | null, to: 'minimum' | null) {
	for (let i = 0; i < ids.length; i += 900)
		db.update(occurrence)
			.set({ level: to })
			.where(and(inArray(occurrence.id, ids.slice(i, i + 900)), eq(occurrence.status, 'done'), from === null ? isNull(occurrence.level) : eq(occurrence.level, from)))
			.run();
}
const correct = worksOut((ids: string[]) => setLevel(ids, null, 'minimum'));

/**
 * The one pass over the old logs. `keepCopy` keeps a copy of the database first; when it can't, nothing is changed and
 * the next start tries again. Returns how many logs it corrected.
 */
export async function correctOldLevels(keepCopy: () => Promise<unknown>): Promise<number> {
	if (read()) return 0;
	const found = findOldLevels();
	const ids = Object.values(found).flat();
	if (ids.length) await keepCopy();
	db.transaction(() => {
		correct(ids);
		write(found);
	});
	return ids.length;
}

export interface OldLevels {
	habitId: string;
	name: string;
	logs: { id: string; date: string }[];
}

/** What the pass corrected for this account and nobody has looked at yet, by habit; habits in `hidden` are left out. */
export function oldLevelsOf(accountId: string, hidden: ReadonlySet<string>): OldLevels[] {
	const ids = read()?.[accountId] ?? [];
	const by = new Map<string, OldLevels>();
	for (let i = 0; i < ids.length; i += 900)
		for (const r of db
			.select({ id: occurrence.id, date: occurrence.date, habitId: habit.id, name: habit.name })
			.from(occurrence)
			.innerJoin(habit, eq(occurrence.habitId, habit.id))
			.where(and(inArray(occurrence.id, ids.slice(i, i + 900)), eq(habit.accountId, accountId), eq(occurrence.level, 'minimum')))
			.orderBy(asc(occurrence.date))
			.all()) {
			if (hidden.has(r.habitId)) continue;
			const h = by.get(r.habitId) ?? { habitId: r.habitId, name: r.name, logs: [] };
			h.logs.push({ id: r.id, date: r.date });
			by.set(r.habitId, h);
		}
	return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The list was looked at: it goes. `back` puts those logs back to Target, but for one whose level changed since. */
export function closeOldLevels(accountId: string, back: boolean) {
	const all = read();
	const ids = all?.[accountId];
	if (!all || !ids) return;
	const { [accountId]: _, ...rest } = all;
	db.transaction(() => {
		if (back) setLevel(ids, 'minimum', null);
		write(rest);
	});
}
