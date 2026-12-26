// Settings › Sync, in words: how it stands, and why it doesn't go on, by the engine's word for it.
import type { Line } from './lines.ts';

/** What the page is told. A computer that syncs has `member`; a server that others sync through has `computers`. */
export interface SyncNow {
	member: { server: string | null; /** When it last went through. */ at: Date | null; why: string | null; waiting: boolean; /** The server is too old to read what is sent from here. */ unread: boolean } | null;
	computers: { id: string; name: string; createdAt: Date; lastUsedAt: Date | null }[] | null;
	/** Why some changes that came in can't be used yet, by the engine's words (`Held`). */
	held: string[];
	os: 'mac' | 'windows' | 'linux';
}

/** What a computer calls itself until it is given a name. */
export const COMPUTER_NAMES: Record<SyncNow['os'], string> = { mac: 'Mac', windows: 'Windows PC', linux: 'Linux PC' };

/** "habits.example.org", of an address as typed. */
export const hostOf = (url: string) => url.trim().replace(/^[a-z][a-z+.-]*:\/\//i, '').replace(/\/.*$/, '') || 'the server';

const WHY: Record<string, (host: string) => string> = {
	address: () => 'Use the address of your server, starting with https://. With http:// your password and data would cross the network for anyone to read.',
	unreachable: (h) => `${h} can’t be reached. Check the address, and that both computers are online.`,
	'not-ittracks': (h) => `${h} answers, but it isn’t an ittracks server.`,
	'no-sync': (h) => `${h} doesn’t let other computers sync through it.`,
	password: () => 'That username and password don’t match.',
	wait: () => 'Too many tries. Wait a little, then try again.',
	'no-password': (h) => `${h} has no password yet. Set one there first.`,
	'many-accounts': (h) => `More than one person has data on ${h}, so nothing can sync with it.`,
	'not-back': (h) => `This computer syncs with ${h} now, but what was here couldn’t take the place of what is there. A copy of it is kept: restore it under Backups.`,
	'no-copy': () => 'ittracks couldn’t keep a copy of what is here, so nothing was replaced. Look at Backups.',
	none: (h) => `${h} has nothing to start from yet. Try again.`,
	unavailable: (h) => `Not everything on ${h} could be read. Try again.`,
	damaged: (h) => `What is on ${h} couldn’t be read. Try again.`,
	newer: (h) => `${h} runs a newer ittracks. Update this computer first.`,
	future: (h) => `The clock here and the one on ${h} are too far apart. Check the date and time on both.`,
	revoked: (h) => `${h} no longer accepts this computer. Sign in again to go on.`
};
export const whyWords = (why: string, host: string) => (WHY[why] ?? ((h: string) => `Something went wrong with ${h}. Try again.`))(host);

/** The one that needs someone first. */
const HELD: [why: string, words: string][] = [
	['newer', 'Some changes come from a newer ittracks. Update this one to get them.'],
	['future', 'Some changes wait, as the clock of the computer they come from is ahead. Check the date and time there and here.'],
	['damaged', 'Some changes from another computer can’t be used here. They are tried again now and then.'],
	['unavailable', 'Some changes aren’t here yet.']
];
/** What is said of changes that came in and can't be used yet. */
export const waitingWords = (held: string[]): string | null => HELD.find(([why]) => held.includes(why))?.[1] ?? null;

const list = (names: string[]) => (names.length > 4 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', '));

/** How it stands on a computer, in a sentence. */
export function memberWords({ server, at, why, waiting, unread }: NonNullable<SyncNow['member']>, held: string[] = []): string {
	if (!server) return 'Only on this computer.';
	const host = hostOf(server);
	if (why) return `Not syncing. ${whyWords(why, host)}`;
	if (unread) return `Through ${host}. It runs an older ittracks, so what you do here only shows there once it is updated.`;
	const up = at ? 'Up to date.' : 'Looking for changes.';
	return `Through ${host}. ${waiting ? 'Changes wait to be sent.' : (waitingWords(held) ?? up)}`;
}

/** Where else the data here is, where it is anywhere else: "on habits.example.org and every computer that syncs through it". */
export function alsoOn(now: SyncNow | null): string | null {
	if (now?.member?.server) return `on ${hostOf(now.member.server)} and every computer that syncs through it`;
	return now?.computers?.length ? 'on every computer that syncs through this server' : null;
}

export const syncLine = ({ member, computers, held }: SyncNow): Line => ({
	id: 'sync',
	label: member ? 'Sync' : 'Computers that sync',
	words: member ? memberWords(member, held) : [computers!.length ? `${list(computers!.map((c) => c.name))}.` : 'None yet.', waitingWords(held)].filter(Boolean).join(' '),
	says: member
		? 'This computer and your server each keep all your data, and what you do on one is on the other a moment later. This computer works without a connection too.'
		: 'A computer that signs in here keeps a full copy of your data and stays the same as this server, also after working without a connection. Phones use this server’s pages.',
	also: 'sync synchronize computer device devices laptop server connect copy'
});

/** "12 habits and 3 day notes". */
export function heldWords({ habits, tasks, notes, todos }: { habits: number; tasks: number; notes: number; todos: number }): string {
	const all = ([[habits, 'habit'], [tasks, 'Task'], [notes, 'day note'], [todos, 'to-do']] as const).filter(([n]) => n).map(([n, one]) => `${n} ${one}${n === 1 ? '' : 's'}`);
	return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
}
