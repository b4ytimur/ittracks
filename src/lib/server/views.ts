// Changing views: one function for every view change, used by the app (/api/views) and by setup
// (core/setup.ts), so a view an assistant makes is checked and saved exactly like one made by hand.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getSettings, getViews, saveViews } from './settings';
import { checkViews } from '#lib/rules/views.ts';
import {
	DEFAULT_VIEW,
	PAGES,
	VIEW_NAME_MAX,
	initialView,
	recordDefault,
	recordPatch,
	savedView,
	settleToday,
	switchTemplate,
	templateById,
	todayState,
	viewSettings,
	viewState,
	viewStateOf,
	type ViewSettings,
	type ViewState
} from '#lib/views.ts';
import { ActionError } from './core/actor';

const page = z.enum(PAGES);
export const viewChange = z.discriminatedUnion('op', [
	/** Change a view's filter, sort and grouping: the view named, else the one the page is on ("default" is the page default). */
	z.object({ op: z.literal('update'), page, view: z.string().max(64).optional(), state: viewState }),
	/** Put the page on one of its views. */
	z.object({ op: z.literal('select'), page, view: z.string().max(64) }),
	/** A new named view with this state; the page is on it after. */
	z.object({ op: z.literal('save'), page, name: z.string().trim().min(1).max(VIEW_NAME_MAX), state: viewState }),
	z.object({ op: z.literal('delete'), id: z.string().max(64) }),
	/** Undo of delete: the view back where it stood, the page on it, and what the page opens with when that was it. Nothing else changes. */
	z.object({ op: z.literal('undelete'), view: savedView, index: z.number().int().min(0), open: z.boolean().default(false) }),
	/** A saved view's new name, typed where it stands in the sentence (TS.10). */
	z.object({ op: z.literal('rename'), id: z.string().max(64), name: z.string().trim().min(1).max(VIEW_NAME_MAX) }),
	/** What the page opens with: "last", "default", or a saved view id. */
	z.object({ op: z.literal('open'), page, value: z.string().max(64) }),
	/** Change layout settings: Today, Habits list, History, hidden features, start page. */
	z.object({
		op: z.literal('patch'),
		today: viewSettings.shape.today.unwrap().partial().optional(),
		habits: viewSettings.shape.habits.unwrap().partial().optional(),
		history: viewSettings.shape.history.unwrap().partial().optional(),
		hidden: viewSettings.shape.hidden.optional(),
		startPage: page.optional()
	}),
	/** Switch view template. `keep` (the default) keeps the settings you changed on top of the old one. */
	z.object({ op: z.literal('template'), id: z.string().max(32), keep: z.boolean().default(true) }),
	/** Put back views from before a template switch (Undo). */
	z.object({ op: z.literal('restore'), views: viewSettings })
]);
export type ViewChange = z.infer<typeof viewChange>;

export interface ViewsChanged {
	views: ViewSettings;
	/** A view `save` made. */
	id?: string;
	/** The views before a template switch, for its Undo. */
	previous?: ViewSettings;
	/** What the rules warn about that this change brought; a warning that stood before it is left out. */
	warnings: string[];
}

/**
 * Apply one view change and save it. `raw` is the change as sent, before Zod filled defaults:
 * `patch` changes only the settings it names. Throws ActionError for a change that can't apply.
 */
export function changeViews(accountId: string, raw: unknown): ViewsChanged {
	const parsed = viewChange.safeParse(raw);
	if (!parsed.success) throw new ActionError('invalid', 'Not a view change');
	const b = parsed.data;
	/** A Today view's state as it is kept, so what is saved here is what is read back (lib/views.ts readViews). */
	const kept = (page: string, state: ViewState) => (page === 'today' ? todayState(state) : state);
	if (b.op === 'update' || b.op === 'save') b.state = kept(b.page, b.state);
	const sentRaw = raw as Record<string, Record<string, unknown> | undefined>;
	const v = getViews(accountId);
	let next: ViewSettings = v;
	let previous: ViewSettings | undefined;
	let id: string | undefined;

	switch (b.op) {
		case 'update': {
			const target = b.view ?? v.active[b.page] ?? initialView(v, b.page);
			if (target === DEFAULT_VIEW) next = { ...v, defaults: { ...v.defaults, [b.page]: b.state }, own: recordDefault(v, b.page, b.state) };
			// Deleted while the change was on its way: nothing left to change.
			else if (!viewStateOf(v, b.page, target)) return { views: v, warnings: [] };
			else next = { ...v, saved: v.saved.map((s) => (s.id === target ? { ...s, state: b.state } : s)) };
			break;
		}
		case 'select':
			if (!viewStateOf(v, b.page, b.view)) throw new ActionError('invalid', 'No such view');
			next = { ...v, active: { ...v.active, [b.page]: b.view } };
			break;
		case 'save':
			id = randomUUID();
			next = {
				...v,
				saved: [...v.saved, savedView.parse({ id, name: b.name, page: b.page, state: b.state })],
				active: { ...v.active, [b.page]: id }
			};
			break;
		case 'delete': {
			const open = { ...v.open };
			const active = { ...v.active };
			for (const p of PAGES) {
				if (open[p] === b.id) delete open[p];
				if (active[p] === b.id) delete active[p];
			}
			next = { ...v, open, active, saved: v.saved.filter((s) => s.id !== b.id) };
			break;
		}
		case 'undelete': {
			const p = b.view.page;
			const saved = [...v.saved];
			if (!saved.some((s) => s.id === b.view.id)) saved.splice(Math.min(b.index, saved.length), 0, b.view);
			// What the page opens with comes back only while it is still what the delete left (none): a choice since stays.
			next = { ...v, saved, active: { ...v.active, [p]: b.view.id }, open: b.open && v.open[p] === undefined ? { ...v.open, [p]: b.view.id } : v.open };
			break;
		}
		case 'rename':
			if (!v.saved.some((s) => s.id === b.id)) throw new ActionError('invalid', 'No such view');
			next = { ...v, saved: v.saved.map((s) => (s.id === b.id ? { ...s, name: b.name } : s)) };
			break;
		case 'open':
			if (b.value !== 'last' && b.value !== 'default' && !v.saved.some((s) => s.id === b.value && s.page === b.page))
				throw new ActionError('invalid', 'No such view');
			next = { ...v, open: { ...v.open, [b.page]: b.value } };
			break;
		case 'patch': {
			// Zod fills defaults for keys that weren't sent; only apply what the request named.
			const named = (raw: unknown, parsed: Record<string, unknown> | undefined) =>
				Object.fromEntries(Object.keys(raw ?? {}).filter((k) => parsed && k in parsed).map((k) => [k, parsed![k]]));
			const sent = (group: string, parsedGroup: Record<string, unknown> | undefined) => named(sentRaw?.[group], parsedGroup);
			const today = sent('today', b.today);
			// The days block's choice field by field too: its Undo puts back the one it changed and keeps the other as it is now.
			if (today.days) today.days = { ...v.today.days, ...named(sentRaw?.today?.days, b.today?.days) };
			const patch = {
				today,
				habits: sent('habits', b.habits),
				history: sent('history', b.history),
				hidden: sentRaw && 'hidden' in sentRaw && b.hidden ? b.hidden : undefined
			};
			next = {
				...v,
				today: { ...v.today, ...patch.today },
				habits: { ...v.habits, ...patch.habits },
				history: { ...v.history, ...patch.history },
				hidden: patch.hidden ?? v.hidden,
				startPage: b.startPage ?? v.startPage,
				// What you change by hand is yours, and stays when you switch template.
				own: recordPatch(v, patch)
			};
			break;
		}
		case 'template':
			if (!templateById(b.id)) throw new ActionError('invalid', 'No such template');
			previous = v;
			next = switchTemplate(v, b.id, { keep: b.keep });
			break;
		case 'restore':
			next = b.views;
			break;
	}
	next = settleToday(viewSettings.parse(next));
	const ctx = { ranges: getSettings(accountId).ranges.length };
	const issues = checkViews(next, ctx);
	const block = issues.find((i) => i.severity === 'block');
	if (block) throw new ActionError('invalid', block.reason);
	saveViews(accountId, next);
	// Only what this change brought: a warning that stood before it is about something else (another page, an older view).
	const stood = new Set(checkViews(v, ctx).map((i) => i.reason));
	return { views: next, id, previous, warnings: issues.filter((i) => !stood.has(i.reason)).map((i) => i.reason) };
}
