// The views a key is told of. A saved view's name is the user's own words for what it is kept to, so a view kept to
// something the key can't see is left out whole, as if it weren't there, as a Stats card is (limit.ts).
import { listIdentities } from '../repo/identities';
import type { ViewSettings, ViewState } from '#lib/views.ts';
import { seesAll, type Actor } from './actor';
import { knownHabits, unseenBy } from './private';

export interface ViewsSeen {
	views: ViewSettings;
	/** The saved views it isn't told of, by id. */
	leftOut: ReadonlySet<string>;
}

const low = (s: string) => s.trim().toLowerCase();

/**
 * A view outlives what it is kept to, and once a habit is deleted for good, or an identity deleted, nothing
 * says any more whether it was private: a key without private access isn't told of those views either.
 */
export function viewsSeen(actor: Actor, views: ViewSettings): ViewsSeen {
	if (seesAll(actor) && actor.scopes.has('private')) return { views, leftOut: new Set() };
	const known = knownHabits(actor);
	const u = unseenBy(actor);
	const identities = listIdentities(actor.accountId);
	// The app keeps an identity by its sentence, an assistant by its id.
	const identityOf = (s: ViewState) => identities.find((i) => i.id === s.identity || low(i.statement) === low(s.identity ?? ''));
	const identitySeen = (s: ViewState) => {
		const i = identityOf(s);
		return !s.identity || (!!i && !u.identities.has(i.id));
	};
	const seen = (s: ViewState) => (!s.habit || known.has(s.habit)) && !s.areas.some((a) => u.areas.has(a)) && identitySeen(s);
	/** A page's Default has no name to give away, so it stays; its habit and Areas are ids, which say nothing, and so is its identity then. */
	const worded = (s: ViewState): ViewState => (identitySeen(s) ? s : { ...s, identity: identityOf(s)?.id ?? 'an identity this key is not shown' });

	const each = (r: Record<string, ViewState>) => Object.fromEntries(Object.entries(r).map(([p, s]) => [p, worded(s)]));

	const saved = views.saved.filter((v) => seen(v.state));
	return {
		views: { ...views, defaults: each(views.defaults), last: each(views.last), saved },
		leftOut: new Set(views.saved.filter((v) => !saved.includes(v)).map((v) => v.id))
	};
}
