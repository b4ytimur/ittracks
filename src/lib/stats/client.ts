// Talking to /api/stats from a page.
export async function statsOp<T = { ok: true; id?: string; warnings?: string[] }>(body: Record<string, unknown>): Promise<T> {
	const res = await fetch('/api/stats', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {
		throw new Error('That didn’t reach ittracks, so nothing changed. Try it again in a moment.');
	});
	if (!res.ok) {
		const j = await res.json().catch(() => null);
		throw new Error(j?.message ?? 'Not saved: ittracks couldn’t save that change, so nothing changed. Try again.');
	}
	return res.json();
}

/** A band Undo that sends `body`: true when it went through, else what the server said (the band shows it, with Retry). */
export const undoOp = (body: Record<string, unknown>) => () => statsOp(body).then(() => true, (e: Error) => e.message);

/** Take a starter pack in, or put one back with its Undo (/api/packs), for a board template that comes from a pack. */
export async function packOp(body: { op: 'take'; id: string } | { op: 'undo'; undo: unknown }): Promise<{ ok: true; undo?: unknown } | { ok: false; error: string }> {
	const res = await fetch('/api/packs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
	if (!res) return { ok: false, error: 'That didn’t reach ittracks, so nothing changed. Try it again in a moment.' };
	const j = (await res.json().catch(() => ({}))) as { undo?: unknown; error?: string };
	return res.ok ? { ok: true, undo: j.undo } : { ok: false, error: j.error ?? 'ittracks couldn’t change your packs, so nothing changed. Try again.' };
}

/** A board as board.delete took it away: its place, and whether Stats opened with it, so board.restore puts it back. */
export interface GoneBoard {
	board: { id: string; name: string } & Record<string, unknown>;
	index: number;
	open: boolean;
}

/** The same board, whatever order its keys came in: nothing about it changed. */
export function sameBoard(a: unknown, b: unknown): boolean {
	const ordered = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
	return ordered(a) === ordered(b);
}

/** A pack taken in for a board, by name, with the Undo that puts it back. */
export interface TakenPack {
	id: string;
	name: string;
	undo: unknown;
}

/** What adding a board did: the board and the pack it took in, for its Undo; or what failed, whether a pack was taken
 *  in on the way (so the page reads again), and why that pack stays when it couldn't go back. */
export type BoardAdded = { ok: true; id: string; pack: TakenPack | null } | { ok: false; error: string; took: boolean; packStays: string | null };

/**
 * A board from a template, or an empty one by its name. A template from a pack you haven't taken takes the pack in
 * first, so the board is made with its measures. When the board then doesn't come, neither does the pack: it goes back,
 * or the answer says why it stays.
 */
export async function addBoard(t: { id: string; pack?: { id: string; name: string } } | null, name: string): Promise<BoardAdded> {
	let pack: TakenPack | null = null;
	if (t?.pack) {
		const took = await packOp({ op: 'take', id: t.pack.id });
		if (!took.ok) return { ok: false, error: `Didn’t add the board “${name}”. ${took.error}`, took: false, packStays: null };
		pack = { ...t.pack, undo: took.undo };
	}
	try {
		const r = await statsOp({ op: 'board.add', template: t?.id ?? null, name: t ? undefined : name });
		if (!r.id) throw new Error('ittracks didn’t say which board it made, so look for it among the boards.');
		return { ok: true, id: r.id, pack };
	} catch (e) {
		const error = `Didn’t add the board “${name}”. ${(e as Error).message}`;
		if (!pack) return { ok: false, error, took: false, packStays: null };
		const back = await packOp({ op: 'undo', undo: pack.undo });
		return { ok: false, error, took: true, packStays: back.ok ? null : `The ${pack.name} pack stays. ${back.error}` };
	}
}

/** What a new board's Undo did: the board taken away, as it was then, whether the pack it took in went back, and why
 *  that pack stays when it couldn't; or why nothing was undone. */
export type BoardUnadded = { ok: true; gone: GoneBoard | null; packBack: boolean; packStays: string | null } | { ok: false; error: string };

/** The Undo of addBoard: the board goes, then the pack it took in. Once the board went, it stays gone. */
export async function unaddBoard(id: string, pack: TakenPack | null): Promise<BoardUnadded> {
	let gone: GoneBoard | null;
	try {
		gone = (await statsOp<{ gone?: GoneBoard }>({ op: 'board.delete', id })).gone ?? null;
	} catch (e) {
		return { ok: false, error: (e as Error).message };
	}
	if (!pack) return { ok: true, gone, packBack: false, packStays: null };
	const back = await packOp({ op: 'undo', undo: pack.undo });
	return { ok: true, gone, packBack: back.ok, packStays: back.ok ? null : `The ${pack.name} pack stays. ${back.error}` };
}

/** The Undo of a board taken away with changes made since it was added: the pack it brought first, when that went
 *  too, so its cards count by the measures they were made with; then the board, in its place. */
export async function putBoardBack(gone: GoneBoard, packId: string | null): Promise<true | string> {
	if (packId) {
		const took = await packOp({ op: 'take', id: packId });
		if (!took.ok) return took.error;
	}
	try {
		await statsOp({ op: 'board.restore', ...gone });
		return true;
	} catch (e) {
		return (e as Error).message;
	}
}
