// The Share page's start lives with the form (src/lib/share.ts), so the server can start from what was sent last.
export { shareStart } from '#lib/share.ts';

/** Questions a template can ask in all: the days, the time and up to eight starting numbers. */
export const MAX_NUMBERS = 8;
