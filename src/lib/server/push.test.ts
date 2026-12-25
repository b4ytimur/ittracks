// A reminder goes out once, at its own time when it has one, with its own words and buttons.
import { beforeAll, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from './db';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { saveHabit } from './repo/habits';
import { sendToAccount, subscribe, subscriptionCount } from './push';
import { runReminders } from './reminders';
import { webpushNotifier } from './notify';
import { habitForm } from '#lib/forms.ts';

const sent = vi.hoisted(() => [] as { title: string; body: string; actions: { action: string }[] }[]);
const how = vi.hoisted(() => ({ last: null as { vapidDetails: { subject: string }; urgency: string } | null, refuse: null as object | null }));
vi.mock('web-push', () => ({ default: { generateVAPIDKeys: () => ({ publicKey: 'a', privateKey: 'b' }), sendNotification: async (_: unknown, m: string, o: typeof how.last) => {
	how.last = o;
	if (how.refuse) throw how.refuse;
	sent.push(JSON.parse(m));
} } }));

let me: string;
const add = (name: string, o: object) => {
	const v = crypto.randomUUID();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: '2026-11-01', remind: true, schedule: { kind: 'interval', every: 1, start: '2026-11-01', variantId: v }, variants: [{ id: v, name: 'Main', slots: [] }], ...o }), '2026-11-22');
};
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('push', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC' });
	subscribe(me, { endpoint: 'https://example.invalid/1', keys: { p256dh: 'x', auth: 'y' } });
	add('Run', { cue: { time: '07:00', place: 'the park', afterHabitId: null, afterText: null, range: null }, reminder: { time: '17:45', text: 'Shoes on', minimum: true, snooze: false } });
	add('Read', { cue: { time: '07:00', place: 'bed', afterHabitId: null, afterText: null, range: null } });
});

it('at its own time, with its own words and buttons', async () => {
	const at = (t: string) => new Date(`2026-11-22T${t}:00Z`);
	await runReminders(webpushNotifier(), at('07:00'));
	expect(sent.map((s) => [s.title, s.body, s.actions.map((a) => a.action)])).toEqual([['Read', '07:00 bed', ['done', 'snooze']]]);
	sent.length = 0;
	await runReminders(webpushNotifier(), at('17:45'));
	expect(sent.map((s) => [s.title, s.body, s.actions.map((a) => a.action)])).toEqual([['Run', 'Shoes on', ['done']]]);
	await runReminders(webpushNotifier(), at('17:46'));
	expect(sent).toHaveLength(1);
});

it('says who to contact at an address Apple takes, and asks for it to go out now', async () => {
	await sendToAccount(me, { title: 'x', body: '', url: '/' });
	// Apple answers 403 BadJwtToken to a contact on localhost or a reserved name (.invalid, .local, .test, .example).
	const contact = new URL(how.last!.vapidDetails.subject);
	expect(contact.protocol).toBe('https:');
	expect(contact.hostname).not.toMatch(/(^|\.)(localhost|invalid|local|test|example)$/);
	expect(how.last!.urgency).toBe('high');
});

it('a refusal is logged with its reason, not the way to the device, and keeps the device; one that is gone is forgotten', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	how.refuse = { statusCode: 403, body: '{"reason":"BadJwtToken"}' };
	expect(await sendToAccount(me, { title: 'x', body: '', url: '/' })).toBe(0);
	expect(warn.mock.calls.flat().join(' ')).toContain('403 {"reason":"BadJwtToken"}');
	expect(warn.mock.calls.flat().join(' ')).not.toContain('/1');
	expect(subscriptionCount(me)).toBe(1);
	how.refuse = { statusCode: 410, body: '' };
	await sendToAccount(me, { title: 'x', body: '', url: '/' });
	expect(subscriptionCount(me)).toBe(0);
	how.refuse = null;
	warn.mockRestore();
});
