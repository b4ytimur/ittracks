// Conflict rules for view settings (src/lib/views.ts).
// "Remember last" and "page default" can't both apply: `open` is one field per page that holds
// either "last", "default" or a saved view, so the conflict can't be stored in the first place.
import { PAGES, type ViewSettings } from '../views';
import { check, defineRules, evaluate, independent, type Issue } from './core';

export interface ViewCtx {
	/** How many named parts of the day the user has. */
	ranges: number;
}

/** Pages whose filter or grouping, saved anywhere, uses Identities. */
const usesIdentities = (v: ViewSettings) =>
	[...Object.values(v.defaults), ...Object.values(v.last), ...v.saved.map((s) => s.state)].some(
		(s) => !!s && (s.identity !== null || s.group === 'identity')
	);

export const viewRules = defineRules<ViewSettings, ViewCtx>({
	template: independent,
	open: [
		check(
			(v) =>
				PAGES.some((p) => {
					const o = v.open[p];
					return !!o && o !== 'last' && o !== 'default' && !v.saved.some((s) => s.id === o && s.page === p);
				}),
			'A page can only open with one of its own saved views'
		)
	],
	active: [
		check(
			(v) =>
				PAGES.some((p) => {
					const a = v.active[p];
					return !!a && a !== 'default' && !v.saved.some((s) => s.id === a && s.page === p);
				}),
			'A page can only be on one of its own views'
		)
	],
	defaults: independent,
	last: independent,
	saved: [check((v) => new Set(v.saved.map((s) => s.id)).size !== v.saved.length, 'Two saved views have the same id')],
	startPage: independent,
	// Today's sections, done, widgets and lines from before each view kept its own words (TS.2): no page shows them now,
	// they are only read to migrate an old view. So they warn about nothing a page would show; a list still can't repeat.
	'today.sections': [check((v) => new Set(v.today.sections.map((s) => s.key)).size !== v.today.sections.length, 'A section is listed twice')],
	'today.done': independent,
	'today.widgets': [
		check((v) => new Set(v.today.widgets).size !== v.today.widgets.length, 'A widget is listed twice')
	],
	'today.lines': independent,
	'today.timeAware': [
		// Each Today view keeps its own (TS.2); the account's tick is only read to migrate.
		check((v, c) => c.ranges === 0 && [v.defaults.today, ...v.saved.filter((s) => s.page === 'today').map((s) => s.state)].some((s) => s?.fits), 'What fits now needs parts of your day, set in Settings', 'warn')
	],
	'today.headline': independent,
	'today.headlineFor': independent,
	'today.order': independent,
	'today.folded': independent,
	'today.days.show': independent,
	'today.days.habit': independent,
	'today.phone.group': independent,
	'today.phone.num': independent,
	'habits.lines': independent,
	'history.phone.earlier': independent,
	'history.phone.year': independent,
	'history.values': independent,
	'history.year': independent,
	// A record of which settings you changed by hand; it blocks nothing.
	own: independent,
	hidden: [
		check(
			(v) => v.hidden.includes('identities') && usesIdentities(v),
			'Identities are switched off, but a view still filters or groups by Identity',
			'warn'
		)
	]
});

export function checkViews(v: ViewSettings, ctx: ViewCtx): Issue[] {
	return evaluate(viewRules, v, ctx);
}
