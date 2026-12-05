// Ids worked out from what a row is, for rows that are one per natural key: a habit's day is one
// row per (habit, date), so its id is a UUIDv5 of exactly that. Two copies of the data that make
// the same day give it the same id, which sync needs, and making a day twice can never leave two.
// Rows a person creates (habits, Tasks, notes) keep random ids.
import { createHash } from 'node:crypto';

/**
 * The one namespace every natural-key id is made in: the same for every account, server and
 * computer, and never changed, or every id made with it would change.
 */
export const ID_NAMESPACE = 'ed5b6fc0-445b-4201-bff9-6f3240102009';

const bytesOf = (uuid: string) => Buffer.from(uuid.replace(/-/g, ''), 'hex');

/** A UUIDv5 (RFC 9562): SHA-1 of the namespace and the name, with the version and variant set. */
export function uuidv5(name: string, namespace = ID_NAMESPACE): string {
	const h = createHash('sha1').update(bytesOf(namespace)).update(name, 'utf8').digest().subarray(0, 16);
	h[6] = (h[6] & 0x0f) | 0x50;
	h[8] = (h[8] & 0x3f) | 0x80;
	const x = h.toString('hex');
	return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** A habit's day: every place that makes one uses this, so a day has one id wherever it is made. */
export const occurrenceIdOf = (habitId: string, date: string) => uuidv5(`${habitId}|${date}`);
