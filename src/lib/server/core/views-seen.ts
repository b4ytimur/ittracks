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

/** The part of what a view is kept to that isn't told: ids, and `identity` is null for one deleted since. Empty: all of it is. */
export interface Untold {
	habit?: string;
	identity?: string | null;
	areas?: string[];
}
type KeptTo = Partial<Pick<ViewState, 'habit' | 'identity' | 'areas'>>;

const low = (s: string) => s.trim().toLowerCase();

/**
 * What an actor isn't told of a view. A view outlives what it is kept to, and once a habit is deleted for good, or an
 * identity deleted, nothing says any more whether it was private: that isn't told either.
 */
export function untoldTo(actor: Actor): (s: KeptTo) => Untold {
	const known = knownHabits(actor);
	const u = unseenBy(actor);
	const identities = listIdentities(actor.accountId);
	return (s) => {
		const areas = (s.areas ?? []).filter((a) => u.areas.has(a));
		// The app keeps an identity by its sentence, an assistant by its id.
		const identity = s.identity ? identities.find((i) => i.id === s.identity || low(i.statement) === low(s.identity!)) : undefined;
		return {
			...(s.habit && !known.has(s.habit) ? { habit: s.habit } : {}),
			...(s.identity && (!identity || u.identities.has(identity.id)) ? { identity: identity?.id ?? null } : {}),
			...(areas.length ? { areas } : {})
		};
	};
}

/** Whether it is told of a view whole. */
export const toldWhole = (u: Untold) => !Object.keys(u).length;

export function viewsSeen(actor: Actor, views: ViewSettings): ViewsSeen {
	if (seesAll(actor) && actor.scopes.has('private')) return { views, leftOut: new Set() };
	const untold = untoldTo(actor);
	/** A page's Default has no name to give away, so it stays; its habit and Areas are ids, which say nothing, and so is its identity then. */
	const worded = (s: ViewState): ViewState => {
		const { identity } = untold(s);
		return identity === undefined ? s : { ...s, identity: identity ?? 'an identity this key is not shown' };
	};

	const each = (r: Record<string, ViewState>) => Object.fromEntries(Object.entries(r).map(([p, s]) => [p, worded(s)]));

	const saved = views.saved.filter((v) => toldWhole(untold(v.state)));
	return {
		views: { ...views, defaults: each(views.defaults), last: each(views.last), saved },
		leftOut: new Set(views.saved.filter((v) => !saved.includes(v)).map((v) => v.id))
	};
}
