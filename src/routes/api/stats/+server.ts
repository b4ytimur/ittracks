import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { boardsWithout, catalogFor, ctxFor, getStats, statsContext } from '#lib/server/stats.ts';
import { getViews } from '#lib/server/settings.ts';
import { cardRules, checkCard } from '#lib/rules/stats.ts';
import { normalize } from '#lib/rules/core.ts';
import { computeCard, drill, unitOf } from '#lib/stats/engine.ts';
import { statCtx } from '#lib/stats/catalog.ts';
import { boardFilter, rangeValue, SHARE_MEASURES, statCard } from '#lib/stats/model.ts';
import { changeStats, statsChange } from '#lib/server/stats-change.ts';
import { ActionError } from '#lib/server/core/actor.ts';
import { statsProblem } from '#lib/stats/problem.ts';
import type { RequestHandler } from './$types';
import { gateApi, lockedJson } from '#lib/server/withhold.ts';

// The change itself is src/lib/server/stats-change.ts, shared with setup. Reads stay here.
const ctxIn = z.object({ range: rangeValue.default('30d'), filter: boardFilter.prefault({}) }).prefault({});
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const reads = z.discriminatedUnion('op', [
	z.object({ op: z.literal('preview'), card: statCard, ctx: ctxIn }),
	z.object({ op: z.literal('drill'), card: statCard, ctx: ctxIn, from: isoDate, to: isoDate, series: z.string().max(200).nullable() })
]);
/** A read or a change, by its op, so what is wrong is said of the setting it is about (statsProblem), not of the union. */
const body = (raw: unknown) => {
	const op = (raw as { op?: unknown } | null)?.op;
	return op === 'preview' || op === 'drill' ? reads.safeParse(raw) : statsChange.safeParse(raw);
};

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	if (!locals.account) error(401);
	const parsed = body(await request.json().catch(() => null));
	if (!parsed.success) error(400, statsProblem(parsed.error));
	const accountId = locals.account.id;
	const b = parsed.data;
	const tz = cookies.get('tz');
	const hidden = getViews(accountId).hidden;

	// Reads first: they change nothing.
	if (b.op === 'preview' || b.op === 'drill') {
		const { P, today } = statsContext(accountId, tz, locals.privacy?.locked);
		const s = getStats(accountId);
		const ctx = ctxFor(today, s, b.ctx);
		const catalog = catalogFor(accountId, P);
		const sc = statCtx(b.card, catalog, { hidden, measures: s.measures });
		const card = statCard.parse(normalize(cardRules, b.card, sc).form);
		if (b.op === 'drill') {
			// Each row is one log, so show it in the unit of one log, not of the card's total.
			const u = unitOf({ ...card, overTime: SHARE_MEASURES.includes(card.perLog) ? 'avg' : 'sum' }, P, ctx);
			return lockedJson(locals, { rows: drill(card, P, ctx, { from: b.from, to: b.to }, b.series), unit: u.unit, kind: u.kind });
		}
		return lockedJson(locals, { result: computeCard(card, P, ctx), issues: checkCard(card, sc), card });
	}

	// A change to a hidden private habit's own cards, or to a board that holds a card kept back with them: its Undo couldn't put that card back.
	gateApi(locals, 'habit' in b && typeof b.habit === 'string' ? b.habit : 'where' in b && 'habit' in b.where ? b.where.habit : null);
	const locked = locals.privacy?.locked;
	if (locked?.size && b.op === 'board.delete') {
		const s = getStats(accountId);
		const all = s.boards.find((x) => x.id === b.id)?.cards.length ?? 0;
		const shown = boardsWithout(accountId, s, statsContext(accountId, tz, locked).P, locked).boards.find((x) => x.id === b.id)?.cards.length ?? 0;
		if (shown < all) error(403, 'This board has a card that is kept back while private habits are hidden: show them first.');
	}
	try {
		const r = changeStats(accountId, b, tz);
		return lockedJson(locals, { ok: true, id: r.id, used: r.used, warnings: r.warnings, gone: r.gone });
	} catch (e) {
		if (e instanceof ActionError) error(e.code === 'not_found' ? 404 : 400, e.message);
		throw e;
	}
};
