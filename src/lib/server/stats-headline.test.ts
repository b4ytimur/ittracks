// The number Today shows for a habit from its Stats: it always has a name, and one picked without a card on the tab
// (an assistant's, or the On Today line's) stays when the tab's cards change; one from a card goes with that card.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { db } from './db';
import { createAccount } from './auth';
import { getViews, saveSettings, saveViews } from './settings';
import { userToday } from './today';
import { saveHabit } from './repo/habits';
import { catalogFor, getStats, headlineTexts, saveStats, statsContext } from './stats';
import { changeStats } from './stats-change';
import { habitForm } from '#lib/forms.ts';
import { habitCards } from '#lib/stats/auto.ts';
import { makeCard } from '#lib/stats/model.ts';
import { chartsOf } from '#lib/stats/sentence.ts';

let me: string;
let run: string;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('statsheadline', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	const today = userToday(me);
	const v = randomUUID();
	run = saveHabit(me, null, habitForm.parse({ name: 'Run', direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } }), today)!;
});

const auto = () => {
	const { P } = statsContext(me, 'UTC');
	return habitCards(P, P.habits.get(run)!);
};
/** A number picked on its own, as an assistant or the On Today line sends it: no title, an id no tab card has. */
const own = () => makeCard({ id: 'opt-direct', title: '', what: { source: 'outcomes' }, perLog: 'rate', overTime: 'avg', range: '30d' });

it('a new account starts with no measures: a pack brings its own', () => {
	expect(getStats(me).measures).toEqual([]);
});

it('a number saved without a name gets the words of what it shows', () => {
	changeStats(me, { op: 'headline', habit: run, card: own() });
	expect(getStats(me).headlines[run].title).toBe('Consistency');
	expect(headlineTexts(me, 'UTC')[run]).toMatch(/^Consistency: /);
	changeStats(me, { op: 'headline', habit: run, card: null });
});

it('one saved before names were kept never reads ": 12 min" on Today', () => {
	const s = getStats(me);
	saveStats(me, { ...s, headlines: { ...s.headlines, [run]: { ...own(), look: { ...own().look, chart: 'tile' } } } });
	expect(headlineTexts(me, 'UTC')[run]).not.toMatch(/^:/);
	expect(headlineTexts(me, 'UTC')[run]).toMatch(/^Consistency: /);
	changeStats(me, { op: 'headline', habit: run, card: null });
});

it('a number picked without a card on the tab stays when a card is removed or the tab goes back to its automatic cards', () => {
	changeStats(me, { op: 'headline', habit: run, card: own() });
	const [first, second] = auto();
	changeStats(me, { op: 'card.delete', where: { habit: run }, id: second.id });
	expect(getStats(me).headlines[run]?.id).toBe('opt-direct');
	changeStats(me, { op: 'card.save', where: { habit: run }, card: { ...first, look: { ...first.look, size: 'full' } } });
	changeStats(me, { op: 'habit.reset', habit: run });
	expect(getStats(me).headlines[run]?.id).toBe('opt-direct');
	changeStats(me, { op: 'headline', habit: run, card: null });
});

it('a number picked for Today takes the place of the Number picked in its row, and its Undo puts that back', () => {
	const rowNum = () => getViews(me).today.headlineFor[run];
	const pickInRow = (k: 'total' | 'streak') => {
		const v = getViews(me);
		saveViews(me, { ...v, today: { ...v.today, headlineFor: { ...v.today.headlineFor, [run]: k } } });
	};
	pickInRow('total');
	changeStats(me, { op: 'headline', habit: run, card: own() });
	expect(rowNum()).toBeUndefined();
	expect(getStats(me).headlines[run]?.id).toBe('opt-direct');
	// The Undo: no number from Stats, and the row's own back.
	changeStats(me, { op: 'headline', habit: run, card: null, row: 'total' });
	expect(rowNum()).toBe('total');
	expect(getStats(me).headlines[run]).toBeUndefined();
	// The usual number, picked on On Today, takes the row's own off too: the view's number shows.
	changeStats(me, { op: 'headline', habit: run, card: null });
	expect(rowNum()).toBeUndefined();
	// A change to the tab's cards leaves the row's own number alone.
	pickInRow('streak');
	changeStats(me, { op: 'habit.reset', habit: run });
	expect(rowNum()).toBe('streak');
	changeStats(me, { op: 'headline', habit: run, card: null });
});

it('a number from a card on the tab goes when that card is removed', () => {
	const [first, second] = auto();
	changeStats(me, { op: 'headline', habit: run, card: second });
	changeStats(me, { op: 'card.delete', where: { habit: run }, id: first.id });
	expect(getStats(me).headlines[run]?.id).toBe(second.id);
	changeStats(me, { op: 'card.delete', where: { habit: run }, id: second.id });
	expect(getStats(me).headlines[run]).toBeUndefined();
	changeStats(me, { op: 'habit.reset', habit: run });
});

it('a split card the tab offers for Today becomes one number there, and stays in step when the card is saved again', () => {
	const split = makeCard({ id: 'by-weekday', title: 'Done by weekday', what: { source: 'outcomes' }, perLog: 'rate', overTime: 'avg', range: '30d', split: 'weekday', look: { chart: 'bars', size: 'full' } });
	const { P } = statsContext(me, 'UTC');
	const offer = { catalog: catalogFor(me, P), measures: getStats(me).measures, hidden: [] };
	expect(chartsOf(split, offer)).toContain('tile');
	changeStats(me, { op: 'card.save', where: { habit: run }, card: split });
	changeStats(me, { op: 'headline', habit: run, card: split });
	const hl = getStats(me).headlines[run];
	expect(hl).toMatchObject({ id: 'by-weekday', split: 'none', look: { chart: 'tile', stacked: false, size: 'small' } });
	changeStats(me, { op: 'card.save', where: { habit: run }, card: { ...split, title: 'Done, any weekday' } });
	expect(getStats(me).headlines[run].title).toBe('Done, any weekday');
	changeStats(me, { op: 'habit.reset', habit: run });
	changeStats(me, { op: 'headline', habit: run, card: null });
});
