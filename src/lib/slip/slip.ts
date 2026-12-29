// What the slip form needs to know, wherever it stands (SlipForm): the habit it is about, and the slip it changes.

/** A habit to break, as its slip form sees it. */
export interface SlipHabit {
	habitId: string;
	name: string;
	/** The earliest date a slip can be logged for. */
	startDate: string;
	/** Cut down to a limit, not quit: each is one of those allowed, so the form says "one" and not "a slip". */
	limited: boolean;
	/** What counts as a slip, in the person's words. */
	slipMeans: string | null;
	/** The feelings to pick from: the form sends the id. */
	triggers: { id: string; name: string }[];
	/** Where and with whom slips were before, to pick again. */
	places: string[];
	with: string[];
}

/** One slip of a day. */
export interface DaySlip {
	id: string;
	time: string | null;
	count: number;
	place: string | null;
	/** The feeling's id, and its name now. */
	feeling: string | null;
	feelingName: string | null;
	withWhom: string | null;
	notes: string | null;
}

/** What counts, in the person's words, said where the form is; nothing where they said none. */
export const slipCounts = (h: Pick<SlipHabit, 'slipMeans' | 'limited'>) => (h.slipMeans ? `Counts as ${h.limited ? 'one' : 'a slip'}: ${h.slipMeans}` : '');
/** The way to the form, as a row of a ⋯ or a sheet. */
export const slipWay = (limited: boolean) => (limited ? 'Log one…' : 'Log a slip…');
/** The form's own name. */
export const slipTitle = (limited: boolean, changes = false) => `${changes ? 'Change' : 'Log'} ${limited ? 'one' : 'a slip'}`;
