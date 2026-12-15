// Areas changed in place, one at a time: rename, recolour, reorder, add, delete and put back.
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { addArea, changeArea, deleteArea, moveAreas, restoreArea } from '#lib/server/repo/areas.ts';
import { AREA_ICON_UNITS, iconFits } from '#lib/settings/areas.ts';
import type { RequestHandler } from './$types';
import { lockedJson } from '#lib/server/withhold.ts';

const id = z.string().uuid();
const name = z.string().trim().min(1).max(40);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
/** One symbol or two letters, counted as they show: a family or a flag made of several is one. */
const icon = z.string().refine(iconFits);
/** An icon an Undo puts back as it was: one set through setup may be longer than the editors take. */
const iconBack = z.string().max(AREA_ICON_UNITS * 4);
const body = z.discriminatedUnion('op', [
	z.object({ op: z.literal('change'), id, name: name.optional(), color: color.optional(), icon: icon.optional() }),
	z.object({ op: z.literal('add'), name }),
	z.object({ op: z.literal('move'), order: z.array(id).max(200) }),
	z.object({ op: z.literal('delete'), id }),
	z.object({
		op: z.literal('restore'),
		deleted: z.object({
			row: z.object({ id, name, color, icon: iconBack, sortOrder: z.number().int() }),
			habitIds: z.array(id).max(2000),
			taskIds: z.array(id).max(5000),
			// The views it was taken out of, so its Undo puts it back in them.
			views: z.array(z.string().max(64)).max(500).optional(),
			// Where it stood in each of them, so it goes back to its place.
			at: z
				.record(z.string().max(64), z.number().int().min(0).max(1000))
				.refine((r) => Object.keys(r).length <= 500)
				.optional()
		})
	})
]);

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.account) error(401);
	const parsed = body.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, 'Not a change to an Area');
	const me = locals.account.id;
	const b = parsed.data;
	switch (b.op) {
		case 'change': {
			const { op: _, id, ...values } = b;
			if (!changeArea(me, id, values)) error(404, 'No such Area');
			return lockedJson(locals, { ok: true });
		}
		case 'add':
			return lockedJson(locals, addArea(me, b.name));
		case 'move':
			moveAreas(me, b.order);
			return lockedJson(locals, { ok: true });
		case 'delete': {
			const deleted = deleteArea(me, b.id);
			if (!deleted) error(404, 'No such Area');
			return lockedJson(locals, { deleted });
		}
		case 'restore':
			restoreArea(me, b.deleted);
			return lockedJson(locals, { ok: true });
	}
};
