import { describe, expect, it } from 'vitest';
import { alsoOn, heldWords, hostOf, memberWords, syncLine, whyWords } from './sync';

const on = { server: 'https://habits.example.org', at: new Date(), why: null, waiting: false, unread: false };

describe('Settings › Sync, in words', () => {
	it('says how it stands on a computer', () => {
		expect(memberWords({ ...on, server: null })).toBe('Only on this computer.');
		expect(memberWords(on)).toBe('Through habits.example.org. Up to date.');
		expect(memberWords({ ...on, waiting: true })).toBe('Through habits.example.org. Changes wait to be sent.');
		// Nothing went through yet since it started, so it can't know.
		expect(memberWords({ ...on, at: null })).toBe('Through habits.example.org. Looking for changes.');
		expect(memberWords({ ...on, why: 'revoked' })).toBe('Not syncing. habits.example.org no longer accepts this computer. Sign in again to go on.');
	});
	it('says that some changes can’t be used yet, by what needs someone first', () => {
		expect(memberWords(on, ['unavailable', 'newer'])).toBe('Through habits.example.org. Some changes come from a newer ittracks. Update this one to get them.');
		expect(memberWords({ ...on, waiting: true }, ['damaged'])).toBe('Through habits.example.org. Changes wait to be sent.');
		// Sent is not seen there, so it is said until the server is updated.
		expect(memberWords({ ...on, waiting: true, unread: true }, ['newer'])).toBe('Through habits.example.org. It runs an older ittracks, so what you do here only shows there once it is updated.');
		const server = (held: string[]) => syncLine({ member: null, computers: [], held, os: 'linux' }).words;
		expect([server(['damaged']), server(['a word from later'])]).toEqual(['None yet. Some changes from another computer can’t be used here. They are tried again now and then.', 'None yet.']);
	});
	it('has a sentence for a word it doesn’t know too', () => {
		expect(whyWords('status 502', 'x.org')).toBe('Something went wrong with x.org. Try again.');
	});
	it('names the computers on a server', () => {
		const c = (name: string) => ({ id: name, name, createdAt: new Date(), lastUsedAt: null });
		const words = (names: string[]) => syncLine({ member: null, computers: names.map(c), held: [], os: 'mac' }).words;
		expect([words([]), words(['Mac', 'Laptop'])]).toEqual(['None yet.', 'Mac, Laptop.']);
	});
	it('says where else the data is', () => {
		expect(alsoOn({ member: on, computers: null, held: [], os: 'mac' })).toBe('on habits.example.org and every computer that syncs through it');
		expect(alsoOn({ member: null, computers: [{ id: 'a', name: 'Mac', createdAt: new Date(), lastUsedAt: null }], held: [], os: 'linux' })).toBe('on every computer that syncs through this server');
		expect([null, { member: { ...on, server: null }, computers: null, held: [], os: 'mac' as const }, { member: null, computers: [], held: [], os: 'linux' as const }].map(alsoOn)).toEqual([null, null, null]);
	});
	it('says what is here, and which server, as typed', () => {
		expect(heldWords({ habits: 1, tasks: 0, notes: 0, todos: 0 })).toBe('1 habit');
		expect(heldWords({ habits: 12, tasks: 3, notes: 1, todos: 0 })).toBe('12 habits, 3 Tasks and 1 day note');
		expect(heldWords({ habits: 0, tasks: 0, notes: 0, todos: 2 })).toBe('2 to-dos');
		expect(['https://a.org/settings', ' a.org:3000 ', ''].map(hostOf)).toEqual(['a.org', 'a.org:3000', 'the server']);
	});
});
