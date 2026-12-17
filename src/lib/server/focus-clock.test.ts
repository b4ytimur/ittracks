// The focus timer's one clock for the account (focus-clock.ts), against a real (in-memory) database: the newer change
// wins and an older one gets the one kept; a private habit's names are never kept; the endpoint's answer keeps a locked
// habit's aim, marked, with no name.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from './db';
import { createAccount } from './auth';
import { lockedAim, readFocusClock, saveFocusClock } from './focus-clock';
import { fresh, start, type Aim, type Held } from '#lib/focus/clock.ts';

let me: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('focus-clock', 'correct horse battery');
});

const aim = (habitId: string, name: string): Aim => ({
	habitId,
	occurrence: `o-${habitId}`,
	date: '2026-12-17',
	name,
	private: false,
	value: 0,
	target: 30,
	unit: 'min',
	parts: { metricId: 'm', name: 'What', options: [{ id: 'a', name: 'Anki' }], split: {} }
});
const held = (at: number, device = 'phone-1', habitId = 'h1', name = 'Spanish'): Held => ({
	clock: start(fresh(undefined, aim(habitId, name)), 1_000_000, () => 'op').clock,
	device,
	kind: 'phone',
	at
});

describe('the clock kept for every device', () => {
	it('keeps the newer change and turns an older one away with the one kept', () => {
		expect(readFocusClock(me, new Set())).toBeNull();
		expect(saveFocusClock(me, held(100), new Set()).ok).toBe(true);
		expect(saveFocusClock(me, { ...held(200, 'laptop-1'), kind: 'computer' }, new Set()).ok).toBe(true);
		const late = saveFocusClock(me, held(150), new Set());
		expect(late.ok).toBe(false);
		expect(late.held).toMatchObject({ device: 'laptop-1', kind: 'computer', at: 200 });
		expect(readFocusClock(me, new Set())?.clock?.aim?.name).toBe('Spanish');
	});
	it('keeps nothing on it as a change too, so a stop beats an older start', () => {
		expect(saveFocusClock(me, { clock: null, device: 'phone-1', kind: 'phone', at: 300 }, new Set()).ok).toBe(true);
		expect(saveFocusClock(me, held(250), new Set()).ok).toBe(false);
		expect(readFocusClock(me, new Set())).toMatchObject({ clock: null, at: 300 });
	});
	it('never keeps a private habit’s names, and reads one made private since without them', () => {
		saveFocusClock(me, held(400, 'phone-1', 'secret', 'Therapy'), new Set(['secret']));
		const a = readFocusClock(me, new Set())?.clock?.aim;
		expect(a).toMatchObject({ habitId: 'secret', name: '', private: true });
		expect(a?.parts?.options).toEqual([{ id: 'a', name: '' }]);
		saveFocusClock(me, held(500, 'phone-1', 'h2', 'Guitar'), new Set());
		expect(readFocusClock(me, new Set(['h2']))?.clock?.aim).toMatchObject({ name: '', private: true });
	});
	it('marks a locked habit’s aim, so a page keeps it (as Today keeps a locked row)', () => {
		const h = held(600, 'phone-1', 'secret', '');
		expect((lockedAim(h, new Set(['secret']))?.clock?.aim as unknown as { locked?: boolean }).locked).toBe(true);
		expect(lockedAim(h, new Set(['other']))).toBe(h);
		expect(lockedAim(null, new Set(['secret']))).toBeNull();
	});
});
