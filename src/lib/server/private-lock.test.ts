// Private habits behind a passcode (option C): one switch for the whole app. While locked, no page gets a private habit's
// name, notes or figures, only its scramble; Today keeps a row for each, in its own list, to log with one press. The passcode
// shows them on one sign-in until they hide, and the recovery phrase (or a server's sign-in password) sets a new one.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from './db';
import { authSession, privateLock } from './db/schema';
import { createAccount, sessionIdOf } from './auth';
import { saveSettings } from './settings';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import {
	SHOWN_IDLE_MS,
	changePasscode,
	checkPasscode,
	hasPasscode,
	hidePrivate,
	makePasscode,
	passcodeProblem,
	privacyOf,
	privateSet,
	readShown,
	resetPasscode,
	showPrivate,
	tidyPhrase
} from './private-lock';
import { WORDS } from './private-words';
import { lockToday, planOf, scrub, withhold } from './withhold';
import { fromPixels, hasPixels, PIXEL_BASE, scrambleOf, scrambleWords } from '#lib/private/scramble.ts';
import { loadToday } from './today';
import { dueBetween, type DueHabit, type DueSource } from '#lib/reminders/due.ts';

let me: string;
let app: Actor;
let token: string;
const ids: Record<string, string> = {};
/** Words only the private habits and their logs hold. */
const SECRET = ['Therapy homework', 'Worry list', 'Secret vice', 'Mood diary', 'felt better after'];
const leaks = (v: unknown) => SECRET.filter((w) => JSON.stringify(v).includes(w));

const session = () => {
	const t = `tok-${Math.random()}`;
	db.insert(authSession).values({ id: sessionIdOf(t), accountId: me, expiresAt: new Date(Date.now() + 86_400_000) }).run();
	return t;
};
const locals = (shownToken?: string) => ({ account: { id: me, username: 'private-lock' }, privacy: privacyOf(me, token, shownToken) }) as unknown as App.Locals;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('private-lock', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	const every = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	runAction(app, 'setup', {
		apply: true,
		changes: [
			{ op: 'add_task', key: 'w', task: { name: 'Worry list' } },
			{ op: 'add_habit', key: 'th', habit: { name: 'Therapy homework', direction: 'build', private: true, cue: { time: '21:00' }, schedule: every, variants: [{ name: 'Default', slots: [{ taskId: 'w' }] }] } },
			{ op: 'add_habit', key: 'sv', habit: { name: 'Secret vice', direction: 'break', private: true } },
			{ op: 'add_habit', habit: { name: 'Mood diary', direction: 'build', scoring: 'track', private: true, schedule: every } },
			{ op: 'add_habit', habit: { name: 'Walk', direction: 'build', schedule: every } }
		]
	});
	runAction(app, 'write_log_note', { habit: 'Therapy homework', text: 'felt better after' });
	const rows = runAction(app, 'describe', {}) as { habits: { id: string; name: string }[] };
	for (const h of rows.habits) ids[h.name] = h.id;
	token = session();
});

describe('the scramble', () => {
	it('is two made-up words from the id, the same every time, in the pixel font’s letters', () => {
		const s = scrambleOf('abc');
		expect(s).toBe(scrambleOf('abc'));
		expect(scrambleOf('abd')).not.toBe(s);
		expect(fromPixels(s)).toBe(scrambleWords('abc'));
		expect(scrambleWords('abc')).toMatch(/^[A-Z][a-z]+ [a-z]+$/);
		expect(hasPixels(s)).toBe(true);
		for (const ch of s.replace(' ', '')) expect(ch.charCodeAt(0) - PIXEL_BASE).toBeGreaterThanOrEqual(0);
		for (const ch of s.replace(' ', '')) expect(ch.charCodeAt(0) - PIXEL_BASE).toBeLessThan(52);
	});
	it('the recovery phrase’s words are 256 plain, different words', () => {
		expect(WORDS).toHaveLength(256);
		expect(new Set(WORDS).size).toBe(256);
		for (const w of WORDS) expect(w).toMatch(/^[a-z]+$/);
	});
});

describe('the passcode', () => {
	it('is not there until it is made: then private habits show as before, kept only from keys', () => {
		expect(hasPasscode(me)).toBe(false);
		expect(privacyOf(me, token, undefined)).toMatchObject({ passcode: false, shown: false });
		expect(privacyOf(me, token, undefined).locked.size).toBe(0);
	});
	it('needs four characters, typed the same twice', () => {
		expect(passcodeProblem('123')).toMatch(/at least 4/);
		expect(passcodeProblem('1234', '1235')).toMatch(/aren't the same/);
		expect(passcodeProblem('1234', '1234')).toBeNull();
	});
	it('once made, locks them, and gives an eight-word phrase to keep', async () => {
		const phrase = await makePasscode(me, '2580');
		expect(phrase!.split(' ')).toHaveLength(8);
		for (const w of phrase!.split(' ')) expect(WORDS).toContain(w);
		expect(await makePasscode(me, '9999')).toBeNull();
		const p = privacyOf(me, token, undefined);
		expect(p.passcode).toBe(true);
		expect([...p.locked].sort()).toEqual([ids['Therapy homework'], ids['Secret vice'], ids['Mood diary']].sort());
	});
	it('shows them on this sign-in only, given the right passcode, until hidden', async () => {
		expect(await showPrivate(me, token, '1111')).toEqual({ ok: false, wait: null });
		const shown = await showPrivate(me, token, '2580');
		if (!shown.ok) throw new Error('not shown');
		expect(privacyOf(me, token, shown.token)).toMatchObject({ shown: true });
		expect(privacyOf(me, token, shown.token).locked.size).toBe(0);
		// Another sign-in, or the token without its own sign-in, shows nothing.
		expect(readShown(session(), shown.token)).toBe(false);
		hidePrivate(shown.token);
		expect(privacyOf(me, token, shown.token)).toMatchObject({ shown: false });
	});
	it('hides them again after ten minutes with nothing done; anything done starts the ten again', async () => {
		const t0 = Date.now();
		const shown = await showPrivate(me, token, '2580', t0);
		if (!shown.ok) throw new Error('not shown');
		expect(readShown(token, shown.token, t0 + SHOWN_IDLE_MS - 1000)).toBe(true);
		expect(readShown(token, shown.token, t0 + 2 * SHOWN_IDLE_MS - 2000)).toBe(true);
		expect(readShown(token, shown.token, t0 + 4 * SHOWN_IDLE_MS)).toBe(false);
	});
	it('after five wrong tries in a row, the next one waits a minute', async () => {
		for (let i = 0; i < 5; i++) expect((await checkPasscode(me, 'nope')).ok).toBe(false);
		const tried = await checkPasscode(me, '2580');
		expect(tried.ok).toBe(false);
		expect(tried.ok === false && tried.wait).toBeGreaterThan(50);
		db.run(`update private_lock set wait_until = null, wrong_tries = 0`);
		expect((await checkPasscode(me, '2580')).ok).toBe(true);
	});
	it('doesn’t let many tries at once in before the first is judged, with the passcode or to set a new one', async () => {
		const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? checkPasscode(me, `${i}`) : resetPasscode(me, { phrase: `${i}` }, '9999'))));
		expect(tries.filter((r) => r.ok)).toEqual([]);
		expect(db.select().from(privateLock).get()!.wrongTries).toBe(5);
		db.run(`update private_lock set wait_until = null, wrong_tries = 0`);
	});
	it('changes, given the one there is', async () => {
		expect((await changePasscode(me, '0000', '1357')).ok).toBe(false);
		expect((await changePasscode(me, '2580', '1357')).ok).toBe(true);
		expect((await checkPasscode(me, '1357')).ok).toBe(true);
	});
	it('forgotten, is set anew with the phrase or the sign-in password, with a new phrase, hiding them everywhere', async () => {
		const shown = await showPrivate(me, token, '1357');
		if (!shown.ok) throw new Error('not shown');
		expect((await resetPasscode(me, { phrase: 'not the phrase at all' }, '4444')).ok).toBe(false);
		const byPassword = await resetPasscode(me, { password: 'correct horse battery' }, '4444');
		expect(byPassword.ok).toBe(true);
		expect(readShown(token, shown.token)).toBe(false);
		if (!byPassword.ok) return;
		const byPhrase = await resetPasscode(me, { phrase: `  ${byPassword.phrase.toUpperCase().replace(/ /g, ',  ')} ` }, '5555');
		expect(byPhrase.ok).toBe(true);
		expect((await checkPasscode(me, '5555')).ok).toBe(true);
		expect(tidyPhrase(' Paper,GRANITE  toast ')).toBe('paper granite toast');
	});
});

describe('a page while they are locked', () => {
	it('gets no name, note or figure of theirs: Today keeps a row for each, with its scramble, in its own list', () => {
		const l = locals();
		const plan = planOf(l)!;
		expect(plan.ids.has(ids['Therapy homework'])).toBe(true);
		const today = new Date().toISOString().slice(0, 10);
		const page = withhold({ ...plan, keep: l.privacy!.locked }, lockToday(l, loadToday(me, today, today), new Set([ids['Mood diary']])));
		expect(leaks(page)).toEqual([]);
		const row = page.build.find((b) => b.habitId === ids['Therapy homework'])!;
		expect(row).toMatchObject({ locked: true, name: scrambleOf(ids['Therapy homework']), cue: { time: '21:00', place: null } });
		expect(page.build.find((b) => b.habitId === ids['Walk'])!.name).toBe('Walk');
		// A habit to break keeps its row too, for Resisted: its scramble and nothing of its days or slips.
		const vice = page.breaking.find((b) => b.habitId === ids['Secret vice'])!;
		expect(vice).toMatchObject({ locked: true, limited: false, name: scrambleOf(ids['Secret vice']), days: 0, triggers: [], limit: null, identities: [] });
		// So does a tracker, with whether it logs without a log to fill in (Done), as it would shown.
		const mood = page.tracking.find((b) => b.habitId === ids['Mood diary'])!;
		expect(mood).toMatchObject({ locked: true, plain: true, name: scrambleOf(ids['Mood diary']), streak: '' });
	});
	it('drops anything about them elsewhere, and scrambles a name left in a sentence', () => {
		const plan = planOf(locals())!;
		const data = {
			list: [{ habitId: ids['Therapy homework'], name: 'Therapy homework' }, { habitId: ids['Walk'], name: 'Walk' }],
			byId: { [ids['Secret vice']]: 3, [ids['Walk']]: 1 },
			ids: [ids['Therapy homework'], ids['Walk']],
			said: 'Logged Therapy homework and Walk.',
			map: new Map([[ids['Secret vice'], 'x']])
		};
		const out = withhold(plan, data);
		expect(out.list.map((x) => x.name)).toEqual(['Walk']);
		expect(Object.keys(out.byId)).toEqual([ids['Walk']]);
		expect(out.ids).toEqual([ids['Walk']]);
		expect(out.said).toBe(`Logged ${scrambleOf(ids['Therapy homework'])} and Walk.`);
		expect(out.map.size).toBe(0);
		expect(scrub(plan, 'therapy homework, again')).toBe(`${scrambleOf(ids['Therapy homework'])}, again`);
	});
	it('shown, gets everything as it is', async () => {
		const shown = await showPrivate(me, token, '5555');
		if (!shown.ok) throw new Error('not shown');
		expect(planOf(locals(shown.token))).toBeNull();
		hidePrivate(shown.token);
	});
});

describe('the mark of which habits are private', () => {
	it('is the same whatever order they come in, and another once one more is', () => {
		const of = (...ids: string[]) => privateSet({ passcode: true, all: new Set(ids) });
		expect(of('a', 'b')).toBe(of('b', 'a'));
		expect(of('a', 'b')).not.toBe(of('a'));
	});
	it('is none while nothing hides them', () => {
		expect(privateSet({ passcode: false, all: new Set(['a']) })).toBeUndefined();
	});
});

describe('a reminder for a private habit behind a passcode', () => {
	it('never names it', () => {
		const h: DueHabit = { id: 'h1', name: 'Therapy homework', direction: 'build', scheduled: true, cue: { time: '21:00', place: 'the desk' }, reminder: null, levels: null, private: true };
		const src: DueSource = {
			accounts: () => [{ id: me, timeZone: 'UTC', dayStart: '00:00', ranges: [] }],
			habits: () => [h],
			sent: () => null,
			status: () => null,
			moments: () => null
		};
		const at = new Date('2026-12-15T21:00:30Z');
		const [d] = dueBetween(src, new Date(at.getTime() - 120_000), at);
		expect(d.msg.title).toBe('ittracks');
		expect(d.msg.body).toBe('A private habit is due at 21:00.');
		expect(JSON.stringify(d.msg)).not.toMatch(/Therapy|desk/);
		h.private = 'quiet';
		expect(dueBetween(src, new Date(at.getTime() - 120_000), at)[0].msg.body).toBe('A habit is due at 21:00.');
	});
});
