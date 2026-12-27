// Look ahead against a real (in-memory) database: rows as Today would have them, nothing made by looking, and the ways in.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { userToday } from './today';
import { saveHabit } from './repo/habits';
import { changeTodo } from './todos';
import { appActor } from './core/actor';
import { runAction } from './core/actions';
import { loadAhead } from './ahead';
import { habitForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';

let me: string;
let today: string;
const d = (n: number) => addDays(today, n);

function add(name: string, more: Record<string, unknown> = {}, names = ['Main']) {
	const variants = names.map((n) => ({ id: randomUUID(), name: n, slots: [] }));
	const make = (more.schedule as ((v: string[]) => unknown) | undefined) ?? ((v: string[]) => ({ kind: 'interval', every: 1, start: d(-5), variantId: v[0] }));
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-5), variants, ...more, schedule: make(variants.map((v) => v.id)) }), today)!;
}
const said = (n: number, page = loadAhead(me, today, 3)) => page.days[n].rows.map((r) => [r.times.join('+'), r.name, r.variant, ...r.inside].filter(Boolean).join(' '));

let group: string;
let secret: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('ahead', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '04:00' });
	today = userToday(me);
	add('Late', { cue: { time: '01:00' } });
	add('Early', { cue: { time: '07:00' } });
	add('Lift', { schedule: (v: string[]) => ({ kind: 'rotation', step: 'variant', order: v.map((variantId) => ({ variantId, restDays: 0 })), onMiss: 'wait', weekdays: [], start: d(0) }) }, ['Upper', 'Lower']);
	group = add('Evening', { variants: [], schedule: () => ({ kind: 'group', target: null, minimum: null }) });
	add('Floss', { parentId: group });
	secret = add('Secret', { parentId: group });
	add('Run', { schedule: (v: string[]) => ({ kind: 'frequency', times: 3, period: 'week', variantId: v[0] }) });
});

describe('looking ahead', () => {
	it('has a day’s rows by the clock of the day, each with its Variant and what is inside', () => {
		// Today's Upper isn't done yet: it counts as done, so tomorrow is Lower's.
		expect(said(0)).toEqual(['07:00 Early', '01:00 Late', 'Evening Floss Secret', 'Lift Lower']);
		expect(said(1)).toContain('Lift Upper');
		expect(loadAhead(me, today, 3).days[0].count).toBe(5);
		expect(loadAhead(me, today, 3).waits).toBe(true);
	});
	it('says how often a habit without days is still to do, once logged one less', () => {
		const left = () => loadAhead(me, today, 3).anyDay.map((a) => [a.name, a.times, a.left]);
		expect(left()).toEqual([['Run', 3, 3]]);
		runAction(appActor(me), 'log_done', { habit: 'Run' });
		expect(left()).toEqual([['Run', 3, 2]]);
	});
	it('says nothing of habits it is to leave out', () => {
		const p = loadAhead(me, today, 3, { without: new Set([secret]) });
		expect(said(0, p)).toContain('Evening Floss');
		expect(p.days[0].count).toBe(4);
		expect(JSON.stringify(p)).not.toContain('Secret');
	});
	it('puts a to-do on its day, unless to-dos are off', () => {
		const id = randomUUID();
		changeTodo(me, { do: 'add', todo: { id, text: 'Call the bank', date: d(2), by: false, time: '10:00', someday: false, repeat: null, items: [], at: Date.now() } }, today);
		expect(loadAhead(me, today, 3, { todos: true }).days.map((x) => x.todos.map((t) => t.text))).toEqual([[], ['Call the bank'], []]);
		expect(loadAhead(me, today, 3).days.flatMap((x) => x.todos)).toEqual([]);
	});
	it('makes no log for a day to come', () => {
		loadAhead(me, today, 14);
		expect(db.select().from(occurrence).all().filter((o) => o.date > today)).toEqual([]);
	});
});

describe('the ways to a day to come', () => {
	const go = async (path: string) => {
		const url = new URL(path, 'http://x');
		const { load } = url.pathname === '/' ? await import('../../routes/(app)/+page.server') : await import('../../routes/(app)/ahead/+page.server');
		try {
			return await (load as unknown as (e: unknown) => unknown)({ url, locals: { account: { id: me } }, cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }, request: new Request(url), setHeaders: () => undefined });
		} catch (e) {
			return (e as { location: string }).location;
		}
	};
	it('sends Today with a later date to it, and today and past days back to Today', async () => {
		expect(await go(`/?day=${d(3)}`)).toBe(`/ahead?day=${d(3)}`);
		expect(await go(`/?day=${d(400)}`)).toBe('/');
		expect(await go(`/ahead?day=${today}`)).toBe('/');
		expect(await go(`/ahead?day=${d(-2)}`)).toBe(`/?day=${d(-2)}`);
		expect(await go('/ahead?day=2026-02-31')).toBe('/ahead');
	});
	it('has the one day with everything on it, or two weeks', async () => {
		const one = (await go(`/ahead?day=${d(3)}`)) as { day: string; days: { date: string; rows: unknown[] }[] };
		expect([one.day, one.days.map((x) => x.date), one.days[0].rows.length]).toEqual([d(3), [d(3)], 4]);
		expect(((await go('/ahead')) as { days: unknown[] }).days).toHaveLength(14);
	});
});
