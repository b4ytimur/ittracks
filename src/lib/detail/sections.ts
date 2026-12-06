// The sections of a habit's page and their order, the same on every habit of a kind.
export const SECTIONS = { what: 'What you do', counts: 'How it counts', slip: 'When you slip', keeps: 'What keeps you at it', about: 'About' } as const;
export type Section = keyof typeof SECTIONS;
export const KINDS = { build: 'habit', group: 'group', track: 'tracker', break: 'habit you break' } as const;
export type Kind = keyof typeof KINDS;
/** A habit's kind, as its page and the start page name it. */
export const kindOf = (h: { direction: string; scoring?: string | null; schedule: { kind: string } | null }): Kind =>
	h.direction !== 'build' ? 'break' : h.schedule?.kind === 'group' ? 'group' : h.scoring === 'track' ? 'track' : 'build';
/**
 * Can a habit of this kind go inside this group or routine (the save checks the same)? A habit you break and a tracker
 * sit in none, as nothing on them is judged; a group only in another group, as a routine's Done marks what is inside it.
 */
export const fitsIn = (kind: Kind, holder: { routine: boolean }): boolean => kind === 'build' || (kind === 'group' && !holder.routine);

const ALL = Object.keys(SECTIONS) as Section[];
/** Every section, the saved ones first in their order, so one that isn't shown now keeps its place. */
export const everySection = (saved: readonly string[] = []): Section[] => [...ALL.filter((s) => saved.includes(s)).sort((a, b) => saved.indexOf(a) - saved.indexOf(b)), ...ALL.filter((s) => !saved.includes(s))];
/** The order was moved away from the one every kind starts with, so there is something to reset. */
export const customOrder = (saved?: readonly string[]): boolean => everySection(saved).join() !== ALL.join();
/** The same list with the shown ones in this order. */
export function movedSections(full: Section[], shown: Section[]): Section[] {
	let i = 0;
	return full.map((s) => (shown.includes(s) ? shown[i++] : s));
}

/** The lines a habit's page shows once they hold something, per kind: each can be on every new one from the start. */
export const LINES_FOR = {
	build: ['when', 'remind', 'levels', 'streak', 'quick', 'raise', 'identity', 'treat', 'reward', 'prep', 'reframe', 'notes', 'inside'],
	group: ['when', 'streak', 'identity', 'treat', 'reward', 'prep', 'reframe', 'notes', 'inside'],
	track: ['when', 'remind', 'identity', 'prep', 'reframe', 'notes'],
	break: ['instead', 'cost', 'identity', 'reframe', 'notes']
} as const satisfies Record<Kind, readonly string[]>;
