// Orders shared by the queries that list habits: by name as a person reads it, so "Chemistry" comes before "CS".
import { sql } from 'drizzle-orm';
import { habit } from './schema';

/** A habit's name without case, for ORDER BY (asc(byName)). */
export const byName = sql`${habit.name} collate nocase`;
