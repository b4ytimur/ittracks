// The views as the app's pages get them while private habits are hidden, and what a page sends back made whole again.
// A saved view kept to something private is left out, as a Stats card is; a page's Default and the days block show as if
// they were kept to nothing. What was left out goes along as a mark (`withheld`: ids, which say nothing), and every change
// and Undo sends it back. So their part comes back also when it was replaced meanwhile, or when private habits show by then.
import { error } from '@sveltejs/kit';
import { DEFAULT_VIEW, PAGES, initialView, viewStateOf, type Own, type Page, type SavedView, type ViewSettings, type ViewState } from '#lib/views.ts';
import { appActor } from './core/actor';
import { listTags } from './repo/tags';
import { toldWhole, untoldTo, type Untold } from './core/views-seen';
import { getViews } from './settings';
import { keepWithheld, planOf, putBackIn } from './withhold';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);

/** What a view is kept to, or the days block (one habit). */
type KeptTo = { habit: string | null; identity?: string | null; areas?: string[]; tags?: string[]; collection?: string | null };
const PARTS = ['habit', 'identity', 'areas', 'tags', 'collection'] as const;

const low = (s: string) => s.trim().toLowerCase();

/** What isn't told as one string: a letter and an id each, so nothing that looks for ids or names in the data finds one. A tag is known by its name, so its id stands for it. */
function markOf(accountId: string, u: Untold) {
	const tags = u.tags ? listTags(accountId).filter((t) => u.tags!.some((name) => low(name) === low(t.name))) : [];
	return [u.habit && `h${u.habit}`, u.identity && `i${u.identity}`, u.collection && `c${u.collection}`, ...(u.areas ?? []).map((a) => `a${a}`), ...tags.map((t) => `t${t.id}`)].filter(Boolean).join(' ');
}
function readMark(accountId: string, mark: unknown): Untold {
	const ids = (k: string) => (typeof mark === 'string' ? mark.split(' ') : []).filter((x) => x[0] === k).map((x) => x.slice(1));
	const tags = ids('t');
	return { habit: ids('h')[0], identity: ids('i')[0], collection: ids('c')[0], areas: ids('a'), tags: tags.length ? listTags(accountId).filter((t) => tags.includes(t.id)).map((t) => t.name) : [] };
}

/** Kept to nothing the page isn't told of. */
const without = <T extends KeptTo>(s: T, u: Untold): T => ({
	...s,
	...(u.habit ? { habit: null } : {}),
	...(u.identity !== undefined ? { identity: null } : {}),
	...(u.collection ? { collection: null } : {}),
	...(u.areas ? { areas: s.areas?.filter((a) => !u.areas!.includes(a)) } : {}),
	...(u.tags ? { tags: s.tags?.filter((t) => !u.tags!.includes(t)) } : {})
});
const more = (had: unknown, back: string[]) => [...new Set([...(Array.isArray(had) ? had : []), ...back])];
/** Kept to it again, where the page didn't choose something else meanwhile. */
const withIt = (s: Obj, u: Untold): Obj => ({
	...s,
	...(u.habit && !s.habit ? { habit: u.habit } : {}),
	...(u.identity && !s.identity ? { identity: u.identity } : {}),
	...(u.collection && !s.collection ? { collection: u.collection } : {}),
	...(u.areas?.length ? { areas: more(s.areas, u.areas) } : {}),
	...(u.tags?.length ? { tags: more(s.tags, u.tags) } : {})
});
/** A state a page sent, made whole by its mark. */
const whole = (accountId: string, { withheld, ...s }: Obj): Obj => withIt(s, readMark(accountId, withheld));

/** What the page isn't told of a view, or null while nothing is hidden from it. */
const untoldHere = (locals: App.Locals) => (planOf(locals) ? untoldTo({ ...appActor(locals.account!.id), hidden: locals.privacy!.locked }) : null);
const hiddenViews = (v: ViewSettings, untold: (s: ViewState) => Untold) => v.saved.filter((s) => !toldWhole(untold(s.state))).map((s) => s.id);

/** `withheld`: the ids of the saved views left out; there at all only while private habits are hidden. */
export type PageViews = ViewSettings & { withheld?: string };

export function shownViews(locals: App.Locals, v: ViewSettings = getViews(locals.account!.id)): PageViews {
	const untold = untoldHere(locals);
	if (!untold) return v;
	const shown = <T extends KeptTo>(s: T): T => {
		const u = untold(s);
		return toldWhole(u) ? s : { ...without(s, u), withheld: markOf(locals.account!.id, u) };
	};
	const each = (r: Record<string, ViewState>) => Object.fromEntries(Object.entries(r).map(([p, s]) => [p, shown(s)]));
	const hidden = hiddenViews(v, untold);
	return {
		...v,
		defaults: each(v.defaults),
		last: each(v.last),
		saved: v.saved.filter((s) => !hidden.includes(s.id)),
		today: { ...v.today, days: shown(v.today.days) },
		...(v.own ? { own: ownWithout(v.own, untold) } : {}),
		withheld: hidden.join(' ')
	};
}

/** Your own changes to a Default hold what it is kept to a second time. */
function ownWithout(own: Own, untold: (s: Partial<KeptTo>) => Untold): Own {
	return Object.fromEntries(
		Object.entries(own).filter(([key, value]) => {
			const part = PARTS.find((k) => new RegExp(`^defaults\\.\\w+\\.${k}$`).test(key));
			return !part || toldWhole(untold({ [part]: value }));
		})
	);
}

/** A view change a page sent, with the part of it the page was never shown. */
export function keptViews(locals: App.Locals, b: unknown): unknown {
	if (!isObj(b)) return b;
	const plan = planOf(locals);
	const untold = untoldHere(locals);
	const now = getViews(locals.account!.id);
	const hidden = untold ? hiddenViews(now, untold) : [];
	if ([b.view, b.id].some((id) => typeof id === 'string' && hidden.includes(id))) error(403, 'This view is kept to something private: show your private habits first.');
	/** By its mark, and while they are hidden by what is stored too: a page that starts afresh (Reset view) sends no mark. */
	const state = (s: Obj, was: KeptTo | undefined): Obj => {
		const u = was && untold ? untold(was) : {};
		return withIt(whole(locals.account!.id, s), u.identity === null ? { ...u, identity: was!.identity } : u);
	};

	if (b.op === 'update' && isObj(b.state) && (PAGES as readonly unknown[]).includes(b.page)) {
		const page = b.page as Page;
		const shown = shownViews(locals, now);
		// A change that names no view is to the one the page shows.
		const active = shown.active[page];
		const view = b.view ?? (active && viewStateOf(shown, page, active) ? active : initialView(shown, page));
		return { ...b, view, state: view === DEFAULT_VIEW ? state(b.state, now.defaults[page]) : b.state };
	}
	if (b.op === 'undelete' && hidden.length && typeof b.index === 'number') {
		// Its place among the views the page shows, as a place among all.
		const next = now.saved.filter((s) => !hidden.includes(s.id))[b.index];
		return { ...b, index: next ? now.saved.indexOf(next) : now.saved.length };
	}
	if (b.op === 'patch' && isObj(b.today)) {
		const { order, headlineFor, days } = b.today;
		return {
			...b,
			today: {
				...b.today,
				...(Array.isArray(order) ? { order: keepWithheld(locals, now.today.order, order) } : {}),
				...(plan && isObj(headlineFor) ? { headlineFor: numbersToo(now, headlineFor, plan.ids) } : {}),
				...(isObj(days) && 'habit' in days ? { days: state(days, now.today.days) } : {})
			}
		};
	}
	if (b.op === 'restore' && isObj(b.views) && typeof b.views.withheld === 'string') return { ...b, views: viewsWhole(locals, now, b.views, b.views.withheld.split(' ')) };
	return b;
}

/** Each private habit's own Number on Today, beside those the page sent. */
const numbersToo = (now: ViewSettings, sent: Obj, ids: ReadonlySet<string>) => ({ ...Object.fromEntries(Object.entries(now.today.headlineFor).filter(([id]) => ids.has(id))), ...sent });

/**
 * Every view as it was before a layout switch, for its Undo. A switch leaves the saved views alone, so those there still are
 * stay as they are: the page never had some of them, and may have had another's words scrambled.
 */
function viewsWhole(locals: App.Locals, now: ViewSettings, { withheld: _, ...v }: Obj, hidden: string[]): Obj {
	const mine = locals.privacy?.all ?? new Set<string>();
	const each = (r: unknown) => (isObj(r) ? Object.fromEntries(Object.entries(r).map(([p, s]) => [p, isObj(s) ? whole(locals.account!.id, s) : s])) : r);
	const defaults = each(v.defaults);
	const saved = (Array.isArray(v.saved) ? v.saved : []) as SavedView[];
	const byId = new Map([...saved, ...now.saved].map((s) => [s.id, s]));
	const own = isObj(v.own) ? { ...v.own } : undefined;
	if (own && isObj(v.defaults) && isObj(defaults))
		for (const [p, s] of Object.entries(v.defaults)) for (const k of PARTS) if (isObj(s) && s.withheld && (defaults[p] as Obj)[k] !== s[k]) own[`defaults.${p}.${k}`] = (defaults[p] as Obj)[k];
	const t = v.today;
	return {
		...v,
		defaults,
		last: each(v.last),
		saved: putBackIn(now.saved.map((s) => s.id), saved.map((s) => s.id), (id) => hidden.includes(id)).map((id) => byId.get(id)),
		...(own ? { own } : {}),
		...(isObj(t)
			? {
					today: {
						...t,
						...(Array.isArray(t.order) ? { order: putBackIn(now.today.order, t.order, (id) => mine.has(id)) } : {}),
						...(isObj(t.headlineFor) ? { headlineFor: numbersToo(now, t.headlineFor, mine) } : {}),
						...(isObj(t.days) ? { days: whole(locals.account!.id, t.days) } : {})
					}
				}
			: {})
	};
}
