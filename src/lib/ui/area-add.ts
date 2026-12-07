// Adding an Area by name where it is needed (+ New Area on a habit, a Task and the Select bar's form): one way to send
// it, and one way to say what went wrong. A reply that isn't ittracks' (a network's sign-in page answering in its
// place) is said as no connection, never as a name it refused.
import { AREA_NAME_MAX } from '#lib/settings/areas.ts';

/** What /api/areas gives back for an add: the Area's id, and whether one of that name was there already. */
export type AreaAdded = { id: string; existed: boolean };

/** Why `name` wasn't added, from the reply's status (null: no answer, or an answer that wasn't ittracks'). */
export function areaAddProblem(name: string, status: number | null): string {
	if (status === null || (status >= 200 && status < 300)) return `Couldn’t add ${name}: ittracks can’t be reached, so nothing was added. Try again.`;
	if (status === 400) return `Couldn’t add ${name}: an Area’s name is 1 to ${AREA_NAME_MAX} characters. Shorten it and try again.`;
	if (status === 401) return `Couldn’t add ${name}: you are signed out, so nothing was added. Sign in and try again.`;
	return `Couldn’t add ${name}: ittracks couldn’t save it, so nothing was added. Try again.`;
}

/** Add an Area called `name`: the Area, or why it wasn't added. */
export async function addAreaNamed(name: string): Promise<{ ok: true; area: AreaAdded } | { ok: false; error: string }> {
	const r = await fetch('/api/areas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'add', name }) }).catch(() => null);
	const a = r?.ok ? ((await r.json().catch(() => null)) as Partial<AreaAdded> | null) : null;
	if (a && typeof a.id === 'string' && a.id) return { ok: true, area: { id: a.id, existed: !!a.existed } };
	return { ok: false, error: areaAddProblem(name, r ? r.status : null) };
}
