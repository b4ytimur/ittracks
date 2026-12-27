import { describe, expect, it } from 'vitest';
import { starterGroupings } from '#lib/groupings.ts';
import { STARTER_KINDS } from '#lib/units.ts';
import { FEATURES } from '#lib/views.ts';
import { ELSEWHERE, FEATURE_HIDES, matches, MAX_PINS, menuNames, passwordChanged, revokeOffer, settingGroups, type Now } from './lines';

const now: Now = {
	today: '2026-11-25',
	username: 'me',
	dayStart: null,
	ranges: [],
	areas: [],
	pinned: [],
	vacations: [],
	pastDays: null,
	nudgeYesterday: true,
	dayNote: false,
	hints: [],
	journalOff: false,
	guidedSetup: true,
	units: STARTER_KINDS,
	measures: [],
	taskTypes: [],
	packs: [],
	groupings: starterGroupings(),
	startPage: 'Today',
	hidden: [],
	devices: 0,
	notify: 'webpush',
	habits: 0,
	keys: [],
	tell: null,
	backup: { plan: { every: 0, folder: '/data/backups', keep: 30 }, state: {}, copies: [], folder: '/data/backups' },
	elsewhere: 0,
	waiting: 0,
	local: false,
	private: { passcode: false, canPassword: true },
	sync: null,
	updateCheck: null,
	still: false,
	lessMotion: false,
	theme: 'Stone',
	scheme: 'device'
};
const words = (id: string, o: Partial<Now> = {}) => settingGroups({ ...now, ...o }).flatMap((g) => g.lines).find((l) => l.id === id)!.words;

describe('the words of a setting', () => {
	it('say how it is now', () => {
		expect(words('daystart')).toBe('At midnight.');
		expect(words('daystart', { dayStart: '04:00' })).toBe('At 04:00.');
		expect(words('past', { pastDays: 7 })).toBe('Up to a week back. Today asks about yesterday.');
		expect(words('past', { pastDays: 5, nudgeYesterday: false })).toBe('Up to 5 days back.');
		expect(words('past', { pastDays: 0, nudgeYesterday: false })).toBe('Off. Only today can be logged.');
		expect(words('daynote', { dayNote: true, journalOff: true })).toBe('On, and hidden while the Journal is off.');
		expect(words('units')).toBe('Time, Weight in kg, Distance in km.');
		expect(words('features', { hidden: ['levels', 'journal'] })).toBe('8 in use. Off: Levels, Journal.');
		expect([0, 1, 3].map((elsewhere) => words('devices', { elsewhere }))).toEqual(['Only this device.', 'This device and 1 other.', 'This device and 3 others.']);
		expect(words('logout', { waiting: 1 })).toBe('1 change on this device is not saved yet.');
		expect(words('private')).toBe('No passcode: they show on every page.');
		expect(words('private', { private: { passcode: true, canPassword: true } })).toBe('A passcode hides them on every page.');
		expect(words('tell')).toBe('Off.');
		expect(words('tell', { tell: 'claude-sonnet-5-6' })).toBe('On, with Claude Sonnet 5.6.');
		expect(words('dust')).toBe('Drifting.');
		// Set up by hand, a new habit is the full page, and on a phone its name and kind.
		expect([{}, { guidedSetup: false }, { guidedSetup: false, phone: true }].map((o) => words('newhabits', o))).toEqual(['Ask how to start.', 'Open the full page.', 'Ask for a name and a kind.']);
		expect(words('dust', { still: true })).toBe('Still.');
		expect(words('dust', { lessMotion: true })).toBe('Still: this device asks for less motion.');
		expect(words('theme')).toBe('Stone, light or dark as this device is.');
		expect(words('theme', { theme: 'Tide', scheme: 'dark' })).toBe('Tide, always dark.');
	});
	it('a vacation that is over is not planned', () => {
		const v = (start: string, end: string) => ({ start, end, note: null });
		expect(words('vacation', { vacations: [v('2026-01-01', '2026-01-05')] })).toBe('None planned.');
		expect(words('vacation', { vacations: [v('2026-01-01', '2026-01-05'), v('2026-11-20', '2026-11-30'), v('2026-12-20', '2026-12-30')] })).toMatch(/^On vacation until .*, and 1 more\.$/);
	});
	it('every feature says what it hides, and every line has its own id', () => {
		expect(Object.keys(FEATURE_HIDES).sort()).toEqual(Object.keys(FEATURES).sort());
		const ids = settingGroups(now).flatMap((g) => g.lines.map((l) => l.id));
		expect(new Set(ids).size).toBe(ids.length);
	});
	it('the desktop app has no password or log out, and keeps its copies on this computer', () => {
		const groups = settingGroups({ ...now, local: true, private: { passcode: true, canPassword: false } });
		// Account keeps only the passcode of private habits: nothing signs in there.
		expect(groups.find((g) => g.id === 'account')!.lines.map((l) => l.id)).toEqual(['private']);
		expect(groups.flatMap((g) => g.lines).find((l) => l.id === 'private')!.says).not.toMatch(/sign-in password sets/);
		expect(groups.flatMap((g) => g.lines).find((l) => l.id === 'backups')!.says).toMatch(/on this computer/);
		expect(settingGroups(now).flatMap((g) => g.lines).find((l) => l.id === 'backups')!.says).toMatch(/on the server/);
	});
	it('a new password names the keys it can revoke, and says what it ended', () => {
		expect(revokeOffer(['Phone'])).toEqual({ label: 'Also revoke my key', says: expect.stringMatching(/^Phone\. Unticked, it goes on/) });
		expect(revokeOffer(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual({ label: 'Also revoke my 6 keys', says: expect.stringMatching(/^a, b, c, d and 2 more\. Unticked, they go on/) });
		expect(passwordChanged({ signedOut: 0, revoked: 0 })).toBe('Password changed.');
		expect(passwordChanged({ signedOut: 1, revoked: 2 })).toBe('Password changed. One other device is logged out. Your 2 keys are revoked.');
	});
	it('only the desktop app has the update check', () => {
		expect(settingGroups(now).map((g) => g.id)).not.toContain('app');
		expect(words('updates', { local: true, updateCheck: true })).toBe('Once a day, on GitHub.');
		expect(words('updates', { local: true, updateCheck: false })).toBe('Off.');
	});
	it('reminders on the desktop are this computer’s', () => {
		expect(words('reminders', { notify: 'host', devices: 1 })).toBe('On for this computer.');
		expect(words('reminders', { notify: 'host', devices: 0 })).toBe('Off for this computer.');
		expect(words('reminders', { devices: 2 })).toBe('On for 2 devices.');
	});
	it('backups count the copies made before a restore', () => {
		const copy = (kind: 'automatic' | 'before-restore', at: string) => ({ file: `x-${at}`, kind, at, bytes: 1 });
		const backup = { ...now.backup, copies: [copy('automatic', '2026-11-25T00:00:00Z'), copy('before-restore', '2026-11-24T00:00:00Z'), copy('before-restore', '2026-11-23T00:00:00Z')] };
		expect(words('backups', { backup })).toBe('Off. 2 other copies.');
		expect(words('backups')).toBe('Off.');
	});
	it('Areas and the app icon’s menu are lines of their own, not places elsewhere', () => {
		expect(words('areas')).toBe('None yet.');
		expect(words('areas', { areas: [{ name: 'Home' }, { name: 'Work' }] })).toBe('Home, Work.');
		expect(words('shortcuts')).toBe('None yet.');
		expect(words('shortcuts', { pinned: ['Read', 'Walk'] })).toBe('Read, Walk.');
		// A habit to break is offered too, and its shortcut logs a slip.
		expect(settingGroups(now).flatMap((g) => g.lines).find((l) => l.id === 'shortcuts')!.says).toMatch(/to break logs a slip/);
		expect(ELSEWHERE.map((e) => e.label)).not.toContain('Areas');
		expect(ELSEWHERE.map((e) => e.label)).not.toContain('App icon shortcuts');
		const areas = settingGroups(now).flatMap((g) => g.lines).find((l) => l.id === 'areas')!;
		for (const q of ['color', 'colour', 'icon', 'emoji', 'order']) expect(matches(q, areas.label, areas.words, areas.says, areas.also), q).toBe(true);
	});
	it('names everything the app icon’s menu holds, in its order, and only what it holds', () => {
		const habits = [
			{ id: 'w', name: 'Walk' },
			{ id: 'g', name: 'Evening routine' },
			{ id: 's', name: 'Snacking' },
			{ id: 'r', name: 'Read' },
			{ id: 'x', name: 'Stretch' }
		];
		// A group pinned before (the assistant may have) is named; one archived (not among the live habits) holds no place.
		expect(menuNames(['s', 'gone', 'g', 'w'], habits)).toEqual(['Snacking', 'Evening routine', 'Walk']);
		// Back from the archive with the menu full: off the menu until there is room.
		expect(menuNames(['w', 'g', 's', 'r', 'x'], habits)).toHaveLength(MAX_PINS);
		expect(menuNames(['w', 'g', 's', 'r', 'x'], habits)).not.toContain('Stretch');
	});
	it('a custom number of past days is said as it is', () => {
		expect(words('past', { pastDays: 14, nudgeYesterday: false })).toBe('Up to 14 days back.');
	});
	it('finds a line by every word typed, in any order', () => {
		expect(matches('back DAYS', 'Logging past days', 'Up to a week back')).toBe(true);
		expect(matches('days never', 'Logging past days')).toBe(false);
	});
});
