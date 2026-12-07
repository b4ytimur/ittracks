// A view's band Undo puts back only what its own change did, never a change made since.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from './db';
import { createAccount } from './auth';
import { getViews } from './settings';
import { changeViews } from './views';
import { viewState } from '#lib/views.ts';
import { ownNumber } from '#lib/view-words.ts';
import { addArea, deleteArea, restoreArea } from './repo/areas';

let me: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('views-undelete', 'correct horse battery');
});

it('brings the view back where it stood, the page on it and opening with it, and keeps what changed since', () => {
	const state = viewState.parse({ sort: 'name' });
	changeViews(me, { op: 'save', page: 'habits', name: 'First', state });
	const mine = changeViews(me, { op: 'save', page: 'habits', name: 'Mine', state }).id!;
	changeViews(me, { op: 'save', page: 'habits', name: 'Last', state });
	changeViews(me, { op: 'open', page: 'habits', value: mine });
	const view = getViews(me).saved.find((s) => s.id === mine)!;

	changeViews(me, { op: 'delete', id: mine });
	// Made since the delete: the Undo leaves it be.
	changeViews(me, { op: 'patch', today: { order: ['gym'], headlineFor: { gym: 'streak' } } });
	changeViews(me, { op: 'undelete', view, index: 1, open: true });

	const v = getViews(me);
	expect(v.saved.map((s) => s.name)).toEqual(['First', 'Mine', 'Last']);
	expect(v.active.habits).toBe(mine);
	expect(v.open.habits).toBe(mine);
	expect(v.today.order).toEqual(['gym']);
	expect(v.today.headlineFor).toEqual({ gym: 'streak' });

	// Twice is once; and a page that opened with the last view keeps that.
	changeViews(me, { op: 'open', page: 'habits', value: 'last' });
	changeViews(me, { op: 'undelete', view, index: 0, open: false });
	expect(getViews(me).saved.filter((s) => s.id === mine)).toHaveLength(1);
	expect(getViews(me).open.habits).toBe('last');
});

it("Undo of Delete view keeps what the page opens with when that was chosen after the delete", () => {
	const mine = changeViews(me, { op: 'save', page: 'habits', name: 'Picked', state: viewState.parse({ sort: 'name' }) }).id!;
	changeViews(me, { op: 'open', page: 'habits', value: mine });
	const view = getViews(me).saved.find((s) => s.id === mine)!;
	changeViews(me, { op: 'delete', id: mine });
	changeViews(me, { op: 'open', page: 'habits', value: 'default' });
	changeViews(me, { op: 'undelete', view, index: 0, open: true });
	expect(getViews(me).saved.some((s) => s.id === mine)).toBe(true);
	expect(getViews(me).open.habits).toBe('default');
});

it("undoing one habit's Number keeps the number picked for another since", () => {
	changeViews(me, { op: 'patch', today: { headlineFor: {} } });
	const pick = (id: string, v: Parameters<typeof ownNumber>[3]) => changeViews(me, { op: 'patch', today: { headlineFor: ownNumber(getViews(me).today.headlineFor, id, id, v).next } });
	pick('read', 'streak');
	pick('gym', 'total');
	// Today's Undo for Read: Read's number before, applied to the numbers as they are now.
	pick('read', '');
	expect(getViews(me).today.headlineFor).toEqual({ gym: 'total' });
});

it("undoing the days block's choice of what it shows keeps the habit chosen since, on another page", () => {
	changeViews(me, { op: 'patch', today: { days: { show: 'year', habit: null } } });
	changeViews(me, { op: 'patch', today: { days: { show: 'month' } } });
	changeViews(me, { op: 'patch', today: { days: { habit: 'gym' } } });
	expect(getViews(me).today.days).toEqual({ show: 'month', habit: 'gym' });
	// The first line's Undo: what it showed before, and nothing else.
	changeViews(me, { op: 'patch', today: { days: { show: 'year' } } });
	expect(getViews(me).today.days).toEqual({ show: 'year', habit: 'gym' });
});

it('a deleted Area leaves the views kept to it, and comes back to them with its Undo', () => {
	const garden = addArea(me, 'Garden')!.id;
	const desk = addArea(me, 'Desk')!.id;
	changeViews(me, { op: 'update', page: 'habits', view: 'default', state: viewState.parse({ areas: [garden, desk] }) });
	const only = changeViews(me, { op: 'save', page: 'today', name: 'Garden only', state: viewState.parse({ areas: [garden] }) }).id!;
	const other = changeViews(me, { op: 'save', page: 'history', name: 'Desk', state: viewState.parse({ areas: [desk] }) }).id!;

	const gone = deleteArea(me, garden)!;
	const v = getViews(me);
	expect(v.defaults.habits?.areas).toEqual([desk]);
	// Kept to it alone, a view shows every Area now, not nothing.
	expect(v.saved.find((s) => s.id === only)?.state.areas).toEqual([]);
	expect(v.saved.find((s) => s.id === other)?.state.areas).toEqual([desk]);
	expect(gone.views?.sort()).toEqual(['default:habits', only].sort());

	restoreArea(me, gone);
	const back = getViews(me);
	// Back at the place it had in each.
	expect(back.defaults.habits?.areas).toEqual([garden, desk]);
	expect(back.saved.find((s) => s.id === only)?.state.areas).toEqual([garden]);
	// An Area no view was kept to says nothing about views.
	expect(deleteArea(me, addArea(me, 'Shed')!.id)?.views).toBeUndefined();
});

it('warns only about what the change brought, not about a warning that stood before it on another page', () => {
	const fits = changeViews(me, { op: 'save', page: 'today', name: 'Fits now', state: viewState.parse({ fits: true }) });
	expect(fits.warnings).toEqual(['What fits now needs parts of your day, set in Settings']);
	// A sort on History says nothing about Today's parts of the day.
	expect(changeViews(me, { op: 'update', page: 'history', view: 'default', state: viewState.parse({ sort: 'name' }) }).warnings).toEqual([]);
	changeViews(me, { op: 'delete', id: fits.id! });
});

it('puts a deleted Area back where it stood in a view, and last for an Undo kept from before places were', () => {
	const [a, b, c] = ['Pos A', 'Pos B', 'Pos C'].map((n) => addArea(me, n)!.id);
	changeViews(me, { op: 'update', page: 'library', view: 'default', state: viewState.parse({ areas: [a, b, c] }) });
	const gone = deleteArea(me, b)!;
	expect(gone.at).toEqual({ 'default:library': 1 });
	restoreArea(me, gone);
	expect(getViews(me).defaults.library?.areas).toEqual([a, b, c]);
	const old = deleteArea(me, a)!;
	restoreArea(me, { ...old, at: undefined });
	expect(getViews(me).defaults.library?.areas).toEqual([b, c, a]);
});

it('keeps a Today view that hides its headline as no number, and what it saves is what reads back', () => {
	const today = getViews(me).defaults.today!;
	const r = changeViews(me, { op: 'update', page: 'today', view: 'default', state: { ...today, hide: ['headline'], status: 'due' } });
	expect(r.views.defaults.today).toMatchObject({ num: 'none', status: 'all' });
	expect(r.views.defaults.today?.hide).not.toContain('headline');
	expect(r.views).toEqual(getViews(me));
	const saved = changeViews(me, { op: 'save', page: 'today', name: 'Headless', state: { ...today, hide: ['headline'] } });
	expect(saved.views.saved.find((s) => s.id === saved.id)?.state).toMatchObject({ num: 'none' });
	expect(saved.views).toEqual(getViews(me));
	// A Habits view keeps what it was sent.
	const habits = changeViews(me, { op: 'update', page: 'habits', view: 'default', state: viewState.parse({ status: 'due' }) });
	expect(habits.views.defaults.habits?.status).toBe('due');
	changeViews(me, { op: 'delete', id: saved.id! });
	changeViews(me, { op: 'update', page: 'today', view: 'default', state: today });
});
