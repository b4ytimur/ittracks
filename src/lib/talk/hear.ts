// Words from speech: what a page sends to api/hear and what comes back.

/** Whether this server can read speech: its model's files are fetched once (server/hear/model.ts). Sizes in bytes. */
export type HearState = /** What reads it isn't installed here. */ { state: 'none' } | { state: 'on'; total: number } | { state: 'getting'; got: number; total: number } | { state: 'off'; total: number; /** Why the last try to fetch them ended. */ failed?: string };

/** Samples a second of what is sent: one channel, 16 bits each, the lower byte first. */
export const RATE = 16_000;
/** Longer than anyone says in one go. */
export const SECONDS_MAX = 120;
/** The most one request carries, in samples. */
export const SAMPLES_MAX = 10 * RATE;
