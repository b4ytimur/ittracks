// Many rows in one statement cost a fraction of what one statement each does.
/** Ids per IN (...) list, and rows per insert: well under SQLite's limit on bound values. */
export const IDS = 500;
export const ROWS = 100;

export const chunks = <T>(xs: T[], size: number): T[][] => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));
