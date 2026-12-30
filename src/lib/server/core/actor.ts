// Who is acting: the app itself, a key, a quick-log link, the MCP server or a reminder button.
// Every action and every event carries one, so a key can be limited and the event log can
// say where a log came from.

/** What a key may do. The app itself may do everything. */
export const SCOPES = {
	read: 'Read habits, logs and stats (values only, no notes)',
	log: 'Log, skip and undo, and add slips',
	notes: 'Read and write notes, the journal and to-dos',
	export: 'Download a full export',
	edit: 'Create and change habits, Tasks and templates (setup and bulk changes)',
	private: 'See habits marked private, with their logs and notes'
} as const;
export type Scope = keyof typeof SCOPES;
export const ALL_SCOPES = Object.keys(SCOPES) as Scope[];

/** Where a change came from, as the event log records it. */
export type Source = 'app' | 'key' | 'link' | 'mcp' | 'reminder' | 'import';

export interface Actor {
	accountId: string;
	source: Source;
	/** The key used, if any. */
	tokenId: string | null;
	scopes: ReadonlySet<Scope>;
	/** Only these habits; null means every habit. */
	habitIds: ReadonlySet<string> | null;
	/** Habits kept from it: private ones, and what is inside them, for a key without private access (core/private.ts). */
	hidden?: ReadonlySet<string>;
	/** What is kept from it isn't mentioned either. */
	quiet?: boolean;
	/** Habits hidden on the screen a tap came from: their own row logs them, but what they logged isn't copied into another habit's log. */
	unshown?: ReadonlySet<string>;
	/** The browser's time zone, when known (the app sends it as a cookie). */
	tz?: string;
	/** The bulk change this is part of: every event written meanwhile carries it, so Undo finds them. */
	batch?: string;
	/** When it was tapped (ms), for one that waited on a device without a connection (core/waited.ts). Unset: just now. */
	madeAt?: number;
}

/** The signed-in person using the app: every scope, every habit. */
export function appActor(accountId: string, tz?: string, source: Source = 'app'): Actor {
	return { accountId, source, tokenId: null, scopes: new Set(ALL_SCOPES), habitIds: null, tz };
}

/** When what this actor does happened. */
export const timeOf = (a: Pick<Actor, 'madeAt'>) => new Date(a.madeAt ?? Date.now());

export const canSeeHabit = (a: Actor, habitId: string) => (!a.habitIds || a.habitIds.has(habitId)) && !a.hidden?.has(habitId);
/** It sees every habit: not limited to some, and nothing private kept from it. */
export const seesAll = (a: Actor) => !a.habitIds && !a.hidden?.size;

/** What a key may do and see, as describe and the action list say it. */
export const accessOf = (a: Actor) => ({
	scopes: [...a.scopes],
	allHabits: seesAll(a),
	// How many are kept from it, so an answer about "all my habits" can say some aren't in it.
	...(a.hidden?.size ? { privateLeftOut: a.hidden.size, private: 'Habits marked private (and what is inside them) are left out: this key has no private access.' } : {})
});

/** A failure an action reports to its caller: a code a program can check and a sentence a person can read. */
export class ActionError extends Error {
	constructor(
		public code: 'unauthorized' | 'forbidden' | 'not_found' | 'invalid' | 'conflict' | 'stale' | 'not_due',
		message: string,
		public details?: unknown
	) {
		super(message);
	}
	get status() {
		return { unauthorized: 401, forbidden: 403, not_found: 404, invalid: 400, conflict: 409, stale: 409, not_due: 409 }[this.code];
	}
}

export function requireScope(a: Actor, scope: Scope) {
	if (!a.scopes.has(scope)) throw new ActionError('forbidden', `This key can't ${SCOPES[scope].toLowerCase()}. Keys can't be changed, so make one with “${scope}” access in Settings → Other apps → Keys.`);
}
