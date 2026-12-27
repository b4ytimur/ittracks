// The settings as lines of words: which there are, in which group, what each says now and what it
// does. The controls are the page's.
import { backupWords, type BackupPlan, type BackupState, type Copy } from '#lib/backups.ts';
import { PAST_DAYS_CHOICES } from '#lib/engine/backfill.ts';
import type { DayRange } from '#lib/engine/day.ts';
import type { PastDays } from '#lib/engine/backfill.ts';
import type { Grouping } from '#lib/groupings.ts';
import { hintCount } from '#lib/hints.ts';
import { PACKS } from '#lib/packs.ts';
import { alsoOn, syncLine, type SyncNow } from './sync.ts';
import { MODELS, type ModelId } from '#lib/tell/tell.ts';
import { TIME, type UnitKind } from '#lib/units.ts';
import { FEATURES, type FeatureKey } from '#lib/views.ts';
import type { Scheme } from '#lib/themes/model.ts';

export interface Now {
	today: string;
	username: string;
	dayStart: string | null;
	ranges: DayRange[];
	/** The Areas, in their order. */
	areas: { name: string }[];
	/** The names of the habits in the app icon's menu, in its order. */
	pinned: string[];
	vacations: { start: string; end: string; note: string | null }[];
	pastDays: PastDays;
	nudgeYesterday: boolean;
	dayNote: boolean;
	journalOff: boolean;
	guidedSetup: boolean;
	/** Read on a phone, where a new habit set up by hand is its name and kind, not the full page. */
	phone?: boolean;
	/** Hints that are done with, and '*' while every hint is off. */
	hints: string[];
	units: UnitKind[];
	measures: { name: string; off?: boolean }[];
	taskTypes: { name: string }[];
	packs: string[];
	groupings: Grouping[];
	startPage: string;
	hidden: FeatureKey[];
	/** Where reminders go: browsers set up, or 1 when they are on for this computer. */
	devices: number;
	/** How reminders go out: the desktop app's own notifications, or Web Push to browsers. */
	notify: 'host' | 'webpush';
	habits: number;
	keys: { name: string }[];
	/** "Say anything": the model it asks; null while it is off. */
	tell: ModelId | null;
	backup: { plan: BackupPlan; state: BackupState; copies: Copy[]; folder: string };
	/** On how many other devices the account is signed in. */
	elsewhere: number;
	/** Saves on this device that the server doesn't have yet. */
	waiting: number;
	/** The desktop app: one account, signed in by the app itself, its data on this computer. */
	local: boolean;
	/** Private habits: whether the account has a passcode, and whether the sign-in password can set a new one. */
	private: { passcode: boolean; canPassword: boolean };
	/** Syncing with other computers; null where it isn't offered. */
	sync: SyncNow | null;
	/** Whether the desktop app checks GitHub for updates; null without the desktop app. */
	updateCheck: boolean | null;
	/** The ground's dust is stilled on this device (EL.13). */
	still: boolean;
	/** This device asks for less motion, which stills the dust whatever the line says. */
	lessMotion: boolean;
	/** The theme in use, by name, and whether it is light or dark as the device is, or always one. */
	theme: string;
	scheme: Scheme;
}
export interface Line {
	id: string;
	label: string;
	words: string;
	/** What it does, said once, in the open line. */
	says: string;
	/** Other words someone may look for it by. */
	also?: string;
}
export interface Group {
	id: string;
	title: string;
	lines: Line[];
}

/** How many habits the app icon's menu holds. */
export const MAX_PINS = 4;
/** A habit the app icon's menu can take: one its quick link logs, so a habit to break (a tap logs a slip or a resisted craving) or a habit to build that isn't a group. */
export const quickLogs = (h: { direction: string; schedule?: { kind: string } | null }) => h.direction === 'break' || h.schedule?.kind !== 'group';
/**
 * The names of what the app icon's menu holds, in its order: every pinned habit that is still there (`habits`, the live
 * ones), a group pinned before included, up to what the menu holds. An archived or deleted one holds no place.
 */
export const menuNames = (pinned: string[], habits: { id: string; name: string }[]) => pinned.flatMap((id) => habits.filter((h) => h.id === id).map((h) => h.name)).slice(0, MAX_PINS);

const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** " 2 other copies." when copies other than the automatic ones are there. */
const others = (copies: Copy[]) => {
	const n = copies.filter((c) => c.kind !== 'automatic').length;
	return n ? ` ${count(n, 'other copy', 'other copies')}.` : '';
};
const names = (xs: string[], max = 4) => (xs.length > max ? `${xs.slice(0, max).join(', ')} and ${xs.length - max} more` : xs.join(', '));
const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
export const featureName = (k: FeatureKey) => FEATURES[k].replace(/ \(.*\)$/, '');

function vacation(s: Now): string {
	const next = s.vacations.filter((v) => v.end >= s.today);
	if (!next.length) return 'None planned.';
	const [v, ...more] = next;
	const when = v.start <= s.today ? `On vacation until ${day(v.end)}` : `${day(v.start)} to ${day(v.end)}`;
	return `${when}${v.note ? `, ${v.note}` : ''}${more.length ? `, and ${count(more.length, 'more', 'more')}` : ''}.`;
}

/** What a feature that is off takes away. What you set in it is always kept. */
export const FEATURE_HIDES: Record<FeatureKey, string> = {
	identities: 'Its button, filter and lines leave Today, Habits and a habit’s page.',
	levels: 'Levels leave a habit’s page and Today.',
	rewards: 'Treats and rewards leave a habit’s page and Today.',
	cost: 'Cost leaves a habit’s page, and money saved leaves Today.',
	prep: 'The day before leaves a habit’s page and Today.',
	ifThen: 'If-then plans leave a habit’s page and Today.',
	reframe: 'Reframe lines leave a habit’s page and Today.',
	progression: 'Suggestions to raise a target leave a habit’s page and Today.',
	journal: 'The Journal, the day note and their export leave.',
	todos: 'The To-dos card leaves Today, what you ticked leaves History, and none reminds you.'
};

/** How light or dark the app is, after its theme's name. */
export const SCHEME_WORDS: Record<Scheme, string> = { device: 'light or dark as this device is.', light: 'always light.', dark: 'always dark.' };

/** "On. 3 of 12 are done with." */
function hintWords(seen: string[]): string {
	const c = hintCount(seen);
	if (c.off) return 'Off.';
	return c.retired ? `On. ${c.retired} of ${c.all} done with.` : 'On.';
}

export function settingGroups(s: Now): Group[] {
	const used = Object.keys(FEATURES).length - s.hidden.length;
	const past = PAST_DAYS_CHOICES.find((c) => c.value === s.pastDays)?.label ?? `Up to ${count(s.pastDays ?? 0, 'day')} back`;
	const server = s.local ? 'this computer' : 'the server';
	const groups: Group[] = [
		{
			id: 'day',
			title: 'Your day',
			lines: [
				{ id: 'daystart', label: 'Day starts', words: s.dayStart && s.dayStart !== '00:00' ? `At ${s.dayStart}.` : 'At midnight.', says: 'Logs before this time count for the day before.', also: 'midnight night time' },
				{ id: 'parts', label: 'Parts of the day', words: s.ranges.length ? `${names(s.ranges.map((r) => r.name))}.` : 'None yet.', says: 'A habit can be set for a part instead of an exact time, and reminds you when it starts. Renaming a part keeps its habits on it.', also: 'morning afternoon evening night' },
				{ id: 'vacation', label: 'Vacation', words: vacation(s), says: 'Every habit pauses. Paused days aren’t due and never break a streak; break-habit counters keep running. One habit is paused on its own page.', also: 'pause holiday break rest' },
				{ id: 'past', label: 'Logging past days', words: `${past.replace(/:.*/, '')}.${s.pastDays === 0 ? ' Only today can be logged.' : s.nudgeYesterday ? ' Today asks about yesterday.' : ''}`, says: 'A day you forgot can be logged from Today, History or a habit’s chain, and counts like one logged on the day. A shorter limit keeps streaks honest. Slips can always be added.', also: 'backfill late yesterday reminder nudge' },
				{ id: 'daynote', label: 'Day note', words: s.journalOff ? (s.dayNote ? 'On, and hidden while the Journal is off.' : 'Off. The Journal is off too.') : s.dayNote ? 'On Today, one free note a day.' : 'Off.', says: 'One free note per day, on Today and on each day. It is not a habit and has no streak. Notes are private: they never go into anything you share.', also: 'journal diary notes' }
			]
		},
		{
			id: 'track',
			title: 'What you track',
			lines: [
				{ id: 'areas', label: 'Areas', words: s.areas.length ? `${names(s.areas.map((a) => a.name), 6)}.` : 'None yet.', says: 'An Area, such as {area}, gathers habits and Tasks; views filter, group and colour by it. Deleting one keeps what was in it.', also: 'colour color colors icon symbol emoji order rename delete life groups' },
				{ id: 'newhabits', label: 'New habits', words: s.guidedSetup ? 'Ask how to start.' : s.phone ? 'Ask for a name and a kind.' : 'Open the full page.', says: 'What + Habit opens, and which lines every new habit shows from the start.', also: 'guided setup editor sections gallery' },
				{ id: 'units', label: 'Units', words: `${names(s.units.filter((k) => !k.off).map((k) => (k.id === TIME ? k.name : `${k.name} in ${k.shown}`)), 6)}.`, says: 'Every number you log can have a unit, and it can be any word. Units of one kind convert into each other; a word that is in no kind never does.', also: `kinds convert step ${s.units.flatMap((k) => k.units.flatMap((x) => [x.name, ...x.also])).join(' ')}` },
				{ id: 'measures', label: 'Measures', words: s.measures.some((m) => !m.off) ? `${names(s.measures.filter((m) => !m.off).map((m) => m.name))}.` : 'None yet.', says: 'A measure works a number out of the fields you log, such as {formula}. Stats cards count logs by it, and a Task’s records list the ones you want.', also: `formula stats records ${s.measures.map((m) => m.name).join(' ')} epley brzycki lombardi` },
				{ id: 'groupings', label: 'Groupings', words: `${names(s.groupings.map((g) => g.name))}.`, says: 'A grouping’s members are tags a Task carries, each at a level that says how much; Stats can split a card by them.', also: `tags levels stats muscle groups ${s.groupings.flatMap((g) => [g.one, ...g.levels.map((l) => l.name)]).join(' ')}` },
				{ id: 'types', label: 'Task types', words: s.taskTypes.length ? `${names(s.taskTypes.map((t) => t.name))}, and the plain ones.` : 'Only the plain ones.', says: 'What a new Task can start from: its fields, whether a clock runs between rows, and what a row is called.', also: `strength cardio fields ${s.taskTypes.map((t) => t.name).join(' ')}` },
				{ id: 'packs', label: 'Starter packs', words: s.packs.length ? `${names(PACKS.filter((p) => s.packs.includes(p.id)).map((p) => p.name))}.` : 'None.', says: 'A pack copies units, groupings, measures and Task types in. They are yours from then on. Taking a pack out removes only what nothing uses.', also: PACKS.map((p) => `${p.name} ${p.brings}`).join(' ') }
			]
		},
		{
			id: 'look',
			title: 'Look',
			lines: [
				{ id: 'theme', label: 'Theme', words: `${s.theme}, ${SCHEME_WORDS[s.scheme]}`, says: 'Colours for the whole app, in light and in dark. Saved with your account, so every device you sign in on gets them.', also: 'colour color colours colors dark light mode night appearance palette accent custom contrast' },
				{ id: 'startpage', label: 'Start page', words: `${s.startPage}.`, says: 'What opens when you start the app from its icon, a bookmark or the address bar.', also: 'open home' },
				{ id: 'shortcuts', label: 'App icon shortcuts', words: s.pinned.length ? `${names(s.pinned)}.` : 'None yet.', says: `Up to ${MAX_PINS} habits show when you long-press the installed app’s icon. A habit to build opens its quick log; one to break logs a slip or a resisted craving.`, also: 'resisted craving slip home screen pinned pin long-press manifest quick log' },
				{ id: 'dust', label: 'Dust on the ground', words: s.lessMotion ? 'Still: this device asks for less motion.' : s.still ? 'Still.' : 'Drifting.', says: 'A few specks drift slowly up behind the page, on this device. Still takes them away at once; the dots stay.', also: 'specks particles motion animation moving movement calm reduce stop distracting' },
				{ id: 'hints', label: 'Hints', words: hintWords(s.hints), says: 'One line beside a thing you haven’t used yet, saying what a press does. Each goes for good once you use its thing or press Got it. Examples in empty fields change from visit to visit, so none of them is the right answer.', also: 'tips help tutorial guide onboarding learn explain first time' },
				{ id: 'features', label: 'Features', words: s.hidden.length ? `${used} in use. Off: ${s.hidden.map(featureName).join(', ')}.` : 'All in use.', says: 'One that is off hides its controls everywhere. What you set in it is kept, and is back when you turn it on.', also: `hide switch off ${Object.values(FEATURES).join(' ')}` }
			]
		},
		{
			id: 'reminders',
			title: 'Reminders',
			lines: [
				s.notify === 'host'
					? { id: 'reminders', label: 'Reminders', words: s.devices ? 'On for this computer.' : 'Off for this computer.', says: 'A habit with a reminder sends a notification at its time, or when its part of the day starts, if it is due and not done yet; a to-do with a time sends one then. They come while ittracks runs on this computer, even with its window closed.', also: 'notifications test computer' }
					: { id: 'reminders', label: 'Reminders', words: s.devices ? `On for ${count(s.devices, 'device')}.` : 'Off on every device.', says: 'A habit with a reminder sends a notification at its time, or when its part of the day starts, if it is due and not done yet; a to-do with a time sends one then. Turn them on for each phone or computer you use.', also: 'push notifications test device' }
			]
		},
		{
			id: 'data',
			title: 'Data',
			lines: [
				{ id: 'download', label: 'Download your data', words: 'A full backup, tables for a spreadsheet, or a page to print.', says: 'The backup holds habits, Tasks, every log, slip, note and setting, and can be put back here or on another ittracks server. Tables are a zip of CSV files with a README that explains every column, for Excel, Google Sheets, Python, R or an AI chat. A page to print shows the habits and dates you pick, day by day.', also: 'export json csv backup print pdf paper report' },
				{ id: 'backups', label: 'Backups', words: backupWords(s.backup.plan, s.backup.state, s.today) + others(s.backup.copies), says: `Copies of the whole database on ${server}, in ${s.backup.folder}: habits, Tasks, logs, notes, settings${s.local ? '' : ', your login'} and keys. Beyond the number you keep, the oldest automatic copies are deleted. Copies made before a restore are kept until you delete them from the folder.`, also: 'backup automatic auto schedule copy copies folder database sqlite nightly hourly weekly restore download' },
				{ id: 'restore', label: 'Restore from a backup', words: 'Replaces what is here.', says: `Every habit, Task, log, note and setting in this account is replaced by the ones in the file. ${s.local ? 'Your keys and reminders stay' : 'Your login, keys and reminder devices stay'}. A copy of what is here now is kept in the backups folder on ${server} first.`, also: 'import json export' },
				{ id: 'journal', label: 'Download the journal', words: s.journalOff ? 'The Journal is switched off.' : 'Everything you wrote, as Markdown.', says: 'One file per day, named as Obsidian names daily notes, with your mood and the habits you did at the top. Unzip it into your vault.', also: 'obsidian markdown notes export' },
				{ id: 'templates', label: 'Templates', words: 'Save a habit as a file, add one, or look in the Gallery.', says: 'A template holds a habit and its Tasks, with its Areas and what its auto-filled slots pick from. Your logs stay here. Share adds a description and questions for the person adding it.', also: 'share export import habit gallery file' },
				...(s.local ? [{ id: 'erase', label: 'Delete all ittracks data on this computer', words: 'Everything, backups included.', says: 'Deletes your habits, Tasks, logs, notes and settings, every copy of them ittracks made, and its log files, after you confirm. ittracks then closes; open it again to start with no data. Removing the app keeps your data; this deletes it.' + (alsoOn(s.sync) ? ` What is ${alsoOn(s.sync)} stays.` : ''), also: 'delete erase remove wipe reset clear uninstall privacy' }] : [])
			]
		},
		...(s.sync ? [{ id: 'sync', title: 'Sync', lines: [syncLine(s.sync)] }] : []),
		{
			id: 'apps',
			title: 'Other apps',
			lines: [
				{ id: 'tell', label: 'Say anything', words: s.tell ? `On, with Claude ${MODELS[s.tell].name}.` : 'Off.', says: 'Say what you did, what you want to know or what should change, in the panel of a phone’s +, typed or with the keyboard’s microphone. It logs at once, with Undo, and shows a change before it is made. Claude, which Anthropic runs, reads what you say, so it needs a key of yours for it.', also: 'talk speak voice microphone mic dictate ai assistant claude anthropic api key haiku sonnet model ask chat' },
				{ id: 'keys', label: 'Keys', words: s.keys.length ? `${names(s.keys.map((k) => k.name))}.` : 'None yet.', says: 'A key lets something else use ittracks as you: a Shortcut or a tag that logs, an assistant that reads your logs, a script that makes a backup. Each gets only what you pick.', also: 'api token integrations access revoke' },
				{ id: 'links', label: 'Quick-log links', words: 'Log from a Shortcut, Siri, a tag or a QR code.', says: 'A link logs as soon as it is opened. Signed in, it works without a key. Anyone with a link that has a key in it can log with it, so keep it private.', also: 'nfc shortcut siri android automation integrations' },
				{ id: 'assistants', label: 'AI assistants', words: 'Claude Desktop, Claude Code, Cursor and others.', says: 'They can read your habits, work out statistics on this server and point to the logs an answer rests on. They log and set things up only when you ask.', also: 'mcp claude chatgpt cursor vscode extension connector connect integrations' },
				{ id: 'scripts', label: 'Scripts', words: '{scriptUse}, for example.', says: 'A key with Export access can download the same files as here.', also: 'curl backup api integrations' }
			]
		},
		...(s.updateCheck === null
			? []
			: [
					{
						id: 'app',
						title: 'This app',
						lines: [{ id: 'updates', label: 'Check for updates', words: s.updateCheck ? 'Once a day, on GitHub.' : 'Off.', says: 'ittracks asks GitHub for the newest release a little after it starts and then once a day, which shows GitHub your IP address and this version. It never installs anything without asking. With this off, look on the releases page yourself.', also: 'update upgrade version new release github privacy network' }]
					}
				]),
		{
			id: 'account',
			title: 'Account',
			lines: [
				{ id: 'password', label: 'Password', words: `Signed in as ${s.username}.`, says: 'At least 8 characters. Every other device is logged out.', also: 'login account username' },
				{
					id: 'private',
					label: 'Private habits',
					words: s.private.passcode ? 'A passcode hides them on every page.' : 'No passcode: they show on every page.',
					says: `A passcode of their own, not your sign-in password, hides private habits on every page until it is given. Forgot it? The recovery phrase you were shown when you made it sets a new one${s.private.canPassword ? ', and so does your sign-in password' : ''}.`,
					also: 'passcode lock hide private secret recovery phrase pin'
				},
				{ id: 'devices', label: 'Signed in on', words: s.elsewhere ? `This device and ${count(s.elsewhere, 'other')}.` : 'Only this device.', says: 'A device stays signed in for 30 days. A new password logs out all but this one.', also: 'devices sessions sign out log out everywhere lost phone' },
				{ id: 'logout', label: 'Log out', words: s.waiting ? `${count(s.waiting, 'change')} on this device ${s.waiting === 1 ? 'is' : 'are'} not saved yet.` : 'On this device.', says: 'You stay signed in everywhere else.', also: 'sign out' }
			]
		}
	];
	// The desktop app signs itself in: there is no password to change and nowhere to log out to. Its passcode stays.
	return s.local ? groups.map((g) => (g.id === 'account' ? { ...g, lines: g.lines.filter((l) => l.id === 'private') } : g)) : groups;
}

/** What a new password offers for the account's keys, by their names. */
export const revokeOffer = (keys: string[]) => ({
	label: keys.length === 1 ? 'Also revoke my key' : `Also revoke my ${keys.length} keys`,
	says: `${names(keys)}. Unticked, ${keys.length === 1 ? 'it goes' : 'they go'} on working. What uses a revoked key stops, and the key can't be brought back.`
});
/** Said once a new password is set. */
export const passwordChanged = ({ signedOut, revoked }: { signedOut: number; revoked: number }) =>
	['Password changed.', signedOut && `${signedOut === 1 ? 'One other device is' : `${signedOut} other devices are`} logged out.`, revoked && `${revoked === 1 ? 'Your key is' : `Your ${revoked} keys are`} revoked.`].filter(Boolean).join(' ');

/** What is set where it acts: the place, and the way there. `phone` is the place on a phone, where that is another. */
export const ELSEWHERE: { label: string; place: string; phone?: string; href: string; also: string }[] = [
	{ label: 'What a page shows, and its views', place: 'The sentence under each page’s title', phone: 'The ⋯ of each page', href: '/', also: 'views filters sort group layout sections widgets lines rows done customize' },
	{ label: 'View templates', place: 'The view’s name on Today, Habits, the Library or History, then Layout: …', phone: 'The ⋯ of Today, Habits, the Library or History: the view’s name, then Layout', href: '/', also: 'layout template minimal standard routine week first breaking first every number quitter data nerd starter' },
	{ label: 'Stats boards', place: 'Stats, the boards’ ⋯', phone: 'Stats, the board’s name', href: '/stats', also: 'cards open' },
	{ label: 'Identities', place: 'Identities: each sentence and the habits that stand for it', phone: 'Each sentence, and the habits that show it', href: '/identities', also: 'who you want to be sentence vote' }
];

/** Every word typed is somewhere in the line. */
export function matches(q: string, ...texts: (string | undefined)[]): boolean {
	const all = texts.join(' ').toLowerCase();
	return q.toLowerCase().split(/\s+/).every((w) => all.includes(w));
}
