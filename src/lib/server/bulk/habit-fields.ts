// Writing bulk-editable habit fields (habitBulk in rules/habit.ts), for a bulk change and for its
// Undo alike: each field's column, and what else a change to it does, as the habit editor's
// save does it. Undo writes the old values through the same function, so a field with an effect
// (days nobody logged) is put back with its effect too.
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { habit } from '../db/schema';
import { areasAfter, settledAfter } from '../repo/habits';
import { userToday } from '../today';
import type { HabitBulkField } from '#lib/rules/habit.ts';
import { defaultLevels, emptyCue } from '#lib/forms.ts';

type Values = Partial<Record<HabitBulkField, unknown>>;
type Unlogged = 'missed' | 'ignore';

type Column = keyof typeof habit.$inferInsert;

/**
 * Where each bulk field is saved: its habit column, and for a field inside a JSON column (the
 * cue's time, Levels on or off) its key there. A new field without one is a type error.
 */
const COLUMN = {
	areaId: ['areaId'],
	remind: ['remind'],
	streakRule: ['streakRule'],
	unlogged: ['unlogged'],
	'levels.enabled': ['levels', 'enabled'],
	'cue.time': ['cue', 'time'],
	'cue.range': ['cue', 'range']
} satisfies Record<HabitBulkField, readonly [Column] | readonly [Column, string]>;
type Row = typeof habit.$inferSelect;
/** A JSON column a habit may hold as null: a key goes into its blank shape, as the habit's form reads it. */
const BLANK: Partial<Record<Column, () => Record<string, unknown>>> = { cue: emptyCue, levels: defaultLevels };
const at = (k: HabitBulkField): readonly [Column, string?] => COLUMN[k];

/**
 * What a change does besides its column, as columns to write with it. Days nobody logged:
 * ignoring them takes the misses written for them away, counting them again recounts from the
 * start on the next settle (repo/habits.ts settledAfter, as the editor's save).
 */
const EFFECT: Partial<Record<HabitBulkField, (id: string, from: unknown, to: unknown) => Partial<typeof habit.$inferInsert>>> = {
	// A new Area counts from today on, as the editor's Area line does: past days keep theirs in Stats.
	areaId: (id, from, to) => {
		const h = db.select({ accountId: habit.accountId, startDate: habit.startDate, earlierAreas: habit.earlierAreas }).from(habit).where(eq(habit.id, id)).get();
		if (!h) return {};
		const before = { areaId: (from as string | null) ?? null, earlierAreas: h.earlierAreas, startDate: h.startDate };
		return { earlierAreas: areasAfter(before, { areaId: (to as string | null) ?? null }, 'today', userToday(h.accountId)) };
	},
	unlogged: (id, from, to) => {
		const h = db.select({ startDate: habit.startDate }).from(habit).where(eq(habit.id, id)).get();
		if (!h) return {};
		return settledAfter(db, id, { startDate: h.startDate, unlogged: from as Unlogged }, { startDate: h.startDate, unlogged: to as Unlogged });
	}
};

const read = (row: Row, k: HabitBulkField) => {
	const [col, key] = at(k);
	const v = row[col as keyof Row];
	return (key ? (v as Record<string, unknown> | null)?.[key] : v) ?? null;
};

/** The fields' values as the habit's row holds them now. */
export function habitFieldsNow(id: string, fields: HabitBulkField[]): Values | null {
	const row = db.select().from(habit).where(eq(habit.id, id)).get();
	if (!row) return null;
	return Object.fromEntries(fields.map((k) => [k, read(row, k)]));
}

/** Change a habit's bulk fields from `from` to `to`, with what each change does besides. */
export function writeHabitFields(id: string, from: Values, to: Values) {
	const row = db.select().from(habit).where(eq(habit.id, id)).get();
	if (!row) return;
	const set: Record<string, unknown> = {};
	for (const k of Object.keys(to) as HabitBulkField[]) {
		const [col, key] = at(k);
		// A key inside a JSON column: the rest of the column stays as it is.
		if (key) set[col] = { ...((set[col] ?? row[col as keyof Row] ?? BLANK[col]?.()) as Record<string, unknown> | null), [key]: to[k] ?? null };
		else set[col] = to[k] ?? null;
		Object.assign(set, EFFECT[k]?.(id, from[k], to[k]));
	}
	db.update(habit).set(set as Partial<typeof habit.$inferInsert>).where(eq(habit.id, id)).run();
}
