// Areas changed in place through /api/areas, from Settings › Areas and from the Area headings on Habits and the
// Library: one way to send a change, and one way to say what went wrong, where the change is now and what to do.

/** What /api/areas takes: a name of 1 to 40 characters, and an icon of one symbol or two letters. */
export const AREA_NAME_MAX = 40;
/** Symbols or letters an icon shows at most. A symbol made of several, such as a family or a flag, counts as one. */
export const AREA_ICON_MAX = 2;
/** Code units an icon takes at most: room for two of the longest symbols (a family with skin tones takes 19). */
export const AREA_ICON_UNITS = 48;

/** The symbols and letters a text shows, each whole: a family or a flag made of several is one. */
export const symbolsOf = (text: string): string[] =>
	typeof Intl !== 'undefined' && 'Segmenter' in Intl ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment) : [...text];

/** Whether /api/areas takes this as an icon. */
export const iconFits = (icon: string) => icon.length <= AREA_ICON_UNITS && symbolsOf(icon).length <= AREA_ICON_MAX;

/** Why this name can't be an Area's, or ''. Said before anything is sent, so a long name is never taken for no connection. */
export function areaNameProblem(name: string): string {
	const n = name.trim();
	if (!n) return 'Not saved: an Area needs a name.';
	if (n.length > AREA_NAME_MAX) return `Not saved: an Area’s name is ${AREA_NAME_MAX} characters at most, and that one has ${n.length}. Shorten it and try again.`;
	return '';
}

/** What a refused change says: no answer, an Area that is gone, a change the server can't take, or one it couldn't save. */
export function areaFailure(status: number | null): string {
	if (status === null) return 'Not saved: ittracks can’t be reached, so the Area is as it was. Try again.';
	if (status === 404) return 'Not saved: that Area is gone, maybe changed on another device. The list shows it as it is now.';
	if (status === 400) return `Not saved: an Area’s name is 1 to ${AREA_NAME_MAX} characters, its icon one symbol or two letters, and its colour a #rrggbb.`;
	if (status === 401) return 'Not saved: you are signed out, so the Area is as it was. Sign in and try again.';
	return 'Not saved: ittracks couldn’t save the Area, so it is as it was. Try again.';
}

/** Whether the same change sent again may go through: no answer, too many at once, or the server failed. */
export const areaRetry = (status: number | null) => status === null || status === 429 || status >= 500;

export type AreaAnswer = { ok: true; data: Record<string, unknown> } | { ok: false; error: string; status: number | null };

/** Send one change to an Area. */
export async function areaOp(body: object): Promise<AreaAnswer> {
	const r = await fetch('/api/areas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
	if (!r?.ok) return { ok: false, error: areaFailure(r ? r.status : null), status: r ? r.status : null };
	return { ok: true, data: ((await r.json().catch(() => ({}))) as Record<string, unknown>) ?? {} };
}

/** An Undo that sends the change back: false when it couldn't. */
export const areaUndo = (body: object) => async () => (await areaOp(body)).ok;
