import { describe, expect, it } from 'vitest';
import { habitsInMyOrder, habitsWords, historyWords, inMyOrder, libraryWords, ownNumber, phoneWords, sentence, todayWords, type TodayCtx } from './view-words';
import { viewState } from './views';

const ctx: TodayCtx = { areas: [{ id: 'a1', name: 'Fitness' }, { id: 'a2', name: 'Focus' }], identities: ['I am a non-smoker.'], parts: true, breaking: true };
const words = (o: object, c = ctx) => todayWords(viewState.parse(o), c);
const word = (o: object, key: string, c = ctx) => words(o, c).find((w) => w.key === key)!;

describe("Today's sentence (TS.1)", () => {
	it('reads the new view as the short sentence', () => {
		expect(sentence(words({}))).toBe('everything, by time, short rows with streaks, done at the end.');
	});
	it('names only drops the number, and every word reads back', () => {
		expect(sentence(words({ rows: 'names', done: 'collapse', group: 'part', fits: true }))).toBe('what fits now, by part of day by time, names only, done folded.');
		expect(sentence(words({ rows: 'open', num: 'none', sort: 'manual', direction: 'break', first: true }))).toBe('only breaking, in my order, breaking first, open rows without a number, done at the end.');
	});
	it('a pick gives the next state, and keeps what it does not name', () => {
		const what = word({ areas: ['a1'] }, 'what');
		expect(what.shown).toBe('everything in Fitness');
		expect(what.pick('scope:now')).toMatchObject({ fits: true, areas: ['a1'] });
		expect(what.pick('area:')).toMatchObject({ areas: [] });
		expect(word({}, 'by').pick('part')).toMatchObject({ group: 'part' });
		expect(word({ group: 'area' }, 'by').pick('mine')).toMatchObject({ group: 'none', sort: 'manual' });
	});
	it('two Areas from an older view still read, as the word they are now', () => {
		const what = word({ areas: ['a1', 'a2'], fits: true }, 'what');
		expect(what.value).toBe('_');
		expect(what.options[0].label).toBe('what fits now in Fitness and Focus');
	});
	it('picks only what can be: no parts of the day, no Areas, nothing to break', () => {
		const bare = { areas: [], identities: [], parts: false, breaking: false };
		const picks = (w: ReturnType<typeof word>) => w.options.filter((o) => !o.href).map((o) => o.value);
		expect(picks(word({}, 'what', bare))).toEqual(['scope:all', 'scope:done']);
		expect(picks(word({}, 'by', bare))).toEqual(['time', 'mine', 'name', 'risk']);
		// A view that already says it keeps its word, so the select shows the truth.
		expect(word({ group: 'part' }, 'by', bare).options.map((o) => o.value)).toContain('part');
	});
	it('says why a choice is missing, and links to where it is set, instead of leaving it out', () => {
		const bare = { areas: [], identities: [], parts: false, breaking: false, identitiesOn: true };
		const needs = (w: ReturnType<typeof word>) => w.options.filter((o) => o.href).map((o) => [o.label, o.href]);
		expect(needs(word({}, 'what', bare))).toEqual([['what fits now: set parts of the day first', '/settings?g=day#parts']]);
		expect(needs(word({}, 'by', bare))).toEqual([
			['by part of day: set parts of the day first', '/settings?g=day#parts'],
			['by Area: add an Area on Habits first', '/habits'],
			['by Identity: say who you want to be first', '/identities']
		]);
		// Identities switched off are left alone: nothing to say about them.
		expect(needs(word({}, 'by', { ...bare, identitiesOn: false })).map(([l]) => l)).not.toContain('by Identity: say who you want to be first');
		expect(needs(word({}, 'by'))).toEqual([]);
	});
	it('"only what is done" is a scope of its own, said and picked', () => {
		expect(word({ status: 'done' }, 'what').shown).toBe('only what is done');
		expect(word({}, 'what').pick('scope:done')).toMatchObject({ status: 'done', fits: false, direction: 'all' });
		expect(word({ status: 'done' }, 'what').pick('scope:all')).toMatchObject({ status: 'all' });
		expect(word({ direction: 'build' }, 'what').shown).toBe('only what to build');
	});
	it('what fits now goes with what to build, as one choice; breaking says why it never does', () => {
		const what = word({}, 'what');
		const nowdue = what.options.find((o) => o.value === 'scope:nowdue')!;
		expect(nowdue).toMatchObject({ label: 'only what to build that fits now', said: 'now shows only what to build that fits now' });
		expect(what.pick('scope:nowdue')).toMatchObject({ fits: true, direction: 'build', status: 'all' });
		// The view that holds both says it, ticks it, and the others each take it apart.
		const both = word({ fits: true, direction: 'build' }, 'what');
		expect(both.shown).toBe('only what to build that fits now');
		expect(both.value).toBe('scope:nowdue');
		expect(both.pick('scope:due')).toMatchObject({ fits: false, direction: 'build' });
		expect(both.pick('scope:now')).toMatchObject({ fits: true, direction: 'all' });
		expect(what.options.find((o) => o.value === 'scope:brk')?.note).toBe('Break habits have no part of the day, so what fits now can’t narrow them.');
		// Without parts of the day there is no what fits now to say anything about.
		const noParts = word({}, 'what', { ...ctx, parts: false });
		expect(noParts.options.map((o) => o.value)).not.toContain('scope:nowdue');
		expect(noParts.options.find((o) => o.value === 'scope:brk')?.note).toBeUndefined();
		expect(word({}, 'what', { ...ctx, breaking: false }).options.map((o) => o.value)).not.toContain('scope:nowdue');
	});
	it('Areas are each on or off, "without an Area" among them, and "in every Area" clears them', () => {
		const what = word({ areas: ['a1'] }, 'what');
		const area = (v: string) => what.options.find((o) => o.value === v)!;
		expect(area('area:a1').checked).toBe(true);
		expect(area('area:a2').checked).toBe(false);
		expect(what.pick('area:a2')).toMatchObject({ areas: ['a1', 'a2'] });
		expect(what.pick('area:a1')).toMatchObject({ areas: [] });
		expect(what.pick('area:-')).toMatchObject({ areas: ['a1', ''] });
		expect(area('area:a2').said).toBe('now shows everything in Fitness and Focus');
		expect(area('area:a1').said).toBe('now shows every Area');
		expect(area('area:').act).toBe(true);
		expect(word({ areas: ['a1', ''] }, 'what').shown).toBe('everything in Fitness or without an Area');
		expect(word({ areas: [''] }, 'what').shown).toBe('everything without an Area');
	});
	it('an Area deleted since reads as "an Area" on every page', () => {
		expect(word({ areas: ['gone'] }, 'what').shown).toBe('everything in an Area');
		const habits = habitsWords(viewState.parse({ areas: ['gone'] }), { areas: [], identities: [], lines: [], setLines: () => {} });
		expect(habits[0].shown).toBe('every habit in an Area');
		const history = historyWords(viewState.parse({ areas: ['gone'] }), { areas: [], habits: [], values: false, setValues: () => {} });
		expect(history[0].shown).toBe('every day in an Area');
	});
	it('the number can be the last value, so a view set to it says it', () => {
		expect(word({ num: 'last' }, 'num').options.find((o) => o.value === 'last')).toMatchObject({ label: 'with the last value', said: 'now shows the last value on its rows' });
		expect(sentence(words({ num: 'last' }))).toBe('everything, by time, short rows with the last value, done at the end.');
	});
	it('every option says what the band will say and what a kept view is called', () => {
		for (const w of words({ areas: ['a1'], identity: 'I am a non-smoker.' }))
			for (const o of w.options) {
				expect(o.said, `${w.key} ${o.value}`).toMatch(/^(now|is) /);
				expect(o.name.length).toBeGreaterThan(0);
			}
	});
	it('where Breaking stands is the last item of "by": its words flip, it never ticks, and a pick flips it back', () => {
		const after = word({}, 'by');
		expect(after.options.at(-1)).toMatchObject({ value: 'breaking:first', label: 'breaking first', said: 'now puts breaking first' });
		expect(after.pick('breaking:first')).toEqual({ ...viewState.parse({}), first: true });
		const first = word({ first: true }, 'by');
		expect(first.options.at(-1)).toMatchObject({ value: 'breaking:first', label: 'breaking after the day', said: 'now puts breaking after the day' });
		expect(first.pick('breaking:first')).toMatchObject({ first: false });
		expect(first.value).not.toBe('breaking:first');
		// An arrangement keeps where Breaking stands.
		expect(first.pick('name')).toMatchObject({ first: true, sort: 'name' });
	});
	it('nothing to break, no Breaking item', () => {
		expect(word({}, 'by', { ...ctx, breaking: false }).options.map((o) => o.value)).not.toContain('breaking:first');
	});
});

describe("Today's sentence on a phone", () => {
	const said = (o: object) => phoneWords(viewState.parse(o), ctx);
	const pick = (o: object, key: string, v: string) => said(o).find((w) => w.key === key)!.pick(v);
	it('has every word a wider screen has, starting without a number and with done folded', () => {
		expect(sentence(said({}))).toBe('everything, by time, short rows without a number, done folded.');
		const keys = (ws: { key: string; options: { value: string }[] }[]) => ws.map((w) => [w.key, w.options.map((o) => o.value)]);
		for (const o of [{}, { group: 'area' }, { rows: 'names' }, { group: 'part', rows: 'full', areas: ['a1'], first: true }]) expect(keys(said(o))).toEqual(keys(words(o)));
	});
	it('reads as the view does where the view says more than it started with', () => {
		expect(sentence(said({ group: 'part', rows: 'open', num: 'week', done: 'keep' }))).toBe('everything, by part of day by time, open rows with this week’s count, done where it was.');
		expect(sentence(said({ areas: ['a1'], sort: 'manual', first: true, done: 'hide' }))).toBe('everything in Fitness, in my order, breaking first, short rows without a number, done hidden.');
	});
	it("keeps a word of its look for the phone, and leaves the wider screen's", () => {
		const area = pick({}, 'by', 'area');
		expect(area).toMatchObject({ group: 'none', num: 'streak', done: 'bottom', phone: { group: 'area' } });
		expect(sentence(phoneWords(area, ctx))).toBe('everything, by Area by time, short rows without a number, done folded.');
		expect(sentence(todayWords(area, ctx))).toBe(sentence(words({})));
		// A second word joins the first, and going back to the view's own is a pick too.
		expect(pick(area, 'num', 'streak').phone).toEqual({ group: 'area', num: 'streak' });
		expect(pick({ group: 'area' }, 'by', 'mine').phone).toEqual({ group: 'none', sort: 'manual' });
		expect(pick({}, 'by', 'breaking:first').phone).toEqual({ first: true });
	});
	it('changes what the view shows on every screen', () => {
		expect(pick({}, 'what', 'area:a1')).toMatchObject({ areas: ['a1'], num: 'streak' });
		expect(pick({}, 'what', 'area:a1').phone).toBeUndefined();
	});
	it('says which of the two a change is about', () => {
		const said1 = (key: string, v: string) => said({}).find((w) => w.key === key)!.options.find((o) => o.value === v)!.said;
		expect(said1('rows', 'open')).toBe('now has open rows on a phone');
		expect(said1('what', 'scope:due')).toBe('now shows only what to build');
	});
});

describe('grips on Today: while the sentence reads "in my order" (MO)', () => {
	it('My order with no groups reads "in my order", and has grips', () => {
		expect(inMyOrder(viewState.parse({ sort: 'manual' }))).toBe(true);
		expect(word({ sort: 'manual' }, 'by').shown).toMatch(/^in my order/);
	});
	it('any other sort has none', () => {
		for (const sort of ['cue', 'name', 'streak']) expect(inMyOrder(viewState.parse({ sort })), sort).toBe(false);
	});
	it('grouped, the order inside the groups is its own word: in my order, it has grips too', () => {
		for (const group of ['area', 'part', 'identity']) {
			expect(inMyOrder(viewState.parse({ sort: 'manual', group })), group).toBe(true);
			expect(inMyOrder(viewState.parse({ sort: 'cue', group })), group).toBe(false);
		}
		const w = words({ sort: 'manual', group: 'area' });
		expect(w.map((x) => x.key)).toEqual(['what', 'by', 'order', 'rows', 'num', 'done']);
		expect(sentence(w)).toBe('everything, by Area in my order, short rows with streaks, done at the end.');
	});
	it('the order word changes the order only, and says it with the grouping', () => {
		const order = word({ group: 'part', sort: 'cue' }, 'order');
		expect(order.pick('mine')).toMatchObject({ group: 'part', sort: 'manual' });
		expect(order.options.find((o) => o.value === 'mine')?.said).toBe('is now by part of day in my order');
		expect(order.options.find((o) => o.value === 'mine')?.note).toBe('Drag ⠿ to move. Shared with Habits.');
		// Where Breaking stands moves to the last word of the arrangement.
		expect(word({ group: 'part', first: true }, 'order').shown).toBe('by time, breaking first');
		expect(word({ group: 'part' }, 'by').options.map((o) => o.value)).not.toContain('breaking:first');
		expect(word({ group: 'part' }, 'order').options.at(-1)?.value).toBe('breaking:first');
	});
	it('ungrouped, there is no order word', () => {
		expect(words({ sort: 'manual' }).map((x) => x.key)).not.toContain('order');
	});
});

describe('grips on Habits: while its sort word reads "in my order" (MO)', () => {
	const sortWord = (sort: string, group = 'none') => habitsWords(viewState.parse({ sort, group }), { areas: [{ id: 'a1', name: 'Fitness' }], identities: [], lines: [], setLines: () => {} }).find((w) => w.key === 'sort')!;
	const shown = (w: ReturnType<typeof sortWord>) => w.options.find((o) => o.value === w.value)!.label;
	it('My order has grips, grouped or not: the order word is its own', () => {
		for (const group of ['none', 'area', 'direction', 'identity']) {
			expect(habitsInMyOrder(viewState.parse({ sort: 'manual', group })), group).toBe(true);
			expect(shown(sortWord('manual', group))).toBe('in my order');
		}
	});
	it('a sort the page has no word for reads "in my order", so it has grips too', () => {
		expect(habitsInMyOrder(viewState.parse({ sort: 'cue' }))).toBe(true);
		expect(shown(sortWord('cue'))).toBe('in my order');
	});
	it('by name, by consistency and newest first have none', () => {
		for (const sort of ['name', 'consistency', 'created']) expect(habitsInMyOrder(viewState.parse({ sort })), sort).toBe(false);
	});
});

describe("a habit's own number, from its open row", () => {
	const all = { h1: 'streak' as const };
	it('sets one, says it, and leaves the map it came from alone', () => {
		expect(ownNumber(all, 'h2', 'Gym', 'week')).toEqual({ next: { h1: 'streak', h2: 'week' }, said: 'Gym now shows done this week.' });
		expect(all).toEqual({ h1: 'streak' });
	});
	it("'' follows the view again", () => {
		expect(ownNumber(all, 'h1', 'Read', '')).toEqual({ next: {}, said: "Read now shows the view's number." });
	});
	it('Nothing says no number', () => {
		expect(ownNumber(all, 'h1', 'Read', 'none')).toEqual({ next: { h1: 'none' }, said: 'Read now shows no number.' });
	});
});

describe('the same sentence on the other pages (TS.12)', () => {
	const areas = [{ id: 'a1', name: 'Fitness' }];
	it('Habits reads its view, and its lines are kept for the account', () => {
		const said: string[] = [];
		const w = habitsWords(viewState.parse({ group: 'area', sort: 'manual' }), { areas, identities: [], lines: ['schedule', 'cue'], setLines: (_, t) => said.push(t) });
		expect(sentence(w)).toBe('every habit, by Area in my order, with schedule and time.');
		const lines = w.find((x) => x.key === 'lines')!;
		lines.set!(lines.options.find((o) => o.label === 'with every line')!.value);
		expect(said).toEqual(['Each habit now shows every line.']);
		expect(sentence(habitsWords(viewState.parse({ direction: 'break', areas: ['a1'], archived: true, group: 'none', sort: 'name' }), { areas, identities: [], lines: ['last'], setLines: () => {} }))).toBe(
			'the habits to break in Fitness and the archived, in one list by name, with last done.'
		);
	});
	it("Habits' lines are a checklist: each line on or off by itself, every line and names only at once", () => {
		const got: [string[], string][] = [];
		const w = habitsWords(viewState.parse({}), { areas, identities: [], lines: ['schedule', 'cue'], setLines: (ls, t) => got.push([ls, t]) });
		const lines = w.find((x) => x.key === 'lines')!;
		expect(lines.options.filter((o) => o.checked !== undefined).map((o) => [o.label, o.checked])).toEqual([
			['schedule', true],
			['time', true],
			['Area', false],
			['consistency', false],
			['last done', false]
		]);
		lines.set!('line:last');
		lines.set!('line:cue');
		lines.set!('set:none');
		expect(got).toEqual([
			[['schedule', 'cue', 'last'], 'Each habit now shows schedule, time and last done.'],
			[['schedule'], 'Each habit now shows schedule.'],
			[[], 'Each habit now shows names only.']
		]);
		// With every line on, "with every line" has nothing to do, so it isn't there.
		const all = habitsWords(viewState.parse({}), { areas, identities: [], lines: ['schedule', 'cue', 'area', 'consistency', 'last'], setLines: () => {} }).find((x) => x.key === 'lines')!;
		expect(all.options.map((o) => o.value)).not.toContain('set:all');
	});
	it('Habits offers by Area with no Areas yet, since New Area ends a list grouped by Area, and says so', () => {
		const group = habitsWords(viewState.parse({}), { areas: [], identities: [], lines: [], setLines: () => {} }).find((x) => x.key === 'group')!;
		expect(group.options.find((o) => o.value === 'area')?.note).toBe('New Area at the end adds one.');
		const sort = habitsWords(viewState.parse({}), { areas, identities: [], lines: [], setLines: () => {} }).find((x) => x.key === 'sort')!;
		expect(sort.options.find((o) => o.value === 'manual')?.note).toBe('Drag ⠿ to move. Shared with Today.');
	});
	it("Library's first word says its search, tags, Area and Collection, and clears them; with nothing to pick it is only said", () => {
		const plain = libraryWords(viewState.parse({}), { areas: false })[0];
		expect(plain.fixed).toBe(true);
		const s = viewState.parse({ tags: ['core', 'legs'], query: ' walk ', areas: ['a1'], collection: 'c1' });
		const what = libraryWords(s, { areas: true, areaList: areas, collections: [{ id: 'c1', name: 'Warm-up' }] })[0];
		expect(what.fixed).toBe(false);
		expect(what.shown).toBe('every Task in Fitness in the Collection Warm-up tagged core and legs matching “walk”');
		expect(what.pick('scope:all')).toMatchObject({ tags: [], query: '', areas: [], collection: null });
		// Said even where the page gives no names.
		expect(libraryWords(s, { areas: true })[0].shown).toBe('every Task in an Area in a Collection tagged core and legs matching “walk”');
		const arch = libraryWords(viewState.parse({}), { areas: true, archived: true })[0];
		expect(arch.pick('more:x:arch')).toMatchObject({ archived: true });
	});
	it("Library's Areas are each on or off, as on Habits and Today, and the archived are said while the view shows them", () => {
		const areas2 = [...areas, { id: 'a2', name: 'Focus' }];
		const c = { areas: true, areaList: areas2, archived: true };
		const what = libraryWords(viewState.parse({ areas: ['a1'] }), c)[0];
		expect(what.options.find((o) => o.value === 'more:a:a1')).toMatchObject({ checked: true, label: 'in Fitness' });
		expect(what.pick('more:a:a2')).toMatchObject({ areas: ['a1', 'a2'] });
		expect(what.pick('more:a:-')).toMatchObject({ areas: ['a1', ''] });
		expect(what.pick('more:a:')).toMatchObject({ areas: [] });
		expect(libraryWords(viewState.parse({ areas: ['a1', 'a2'] }), c)[0].shown).toBe('every Task in Fitness and Focus');
		expect(libraryWords(viewState.parse({ areas: [''] }), c)[0].shown).toBe('every Task without an Area');
		expect(libraryWords(viewState.parse({ archived: true }), c)[0].shown).toBe('every Task and the archived');
		expect(what.options.find((o) => o.value === 'more:x:arch')?.said).toBe('now shows every Task in Fitness and the archived');
	});
	it('Library without its column, as on a phone, picks a Collection and the tags in its words, each with its count', () => {
		const collections = [{ id: 'c1', name: 'Gym' }, { id: 'c2', name: 'Gym › Legs' }];
		const held: Record<string, number> = { 'area a1': 4, 'collection c1': 3, 'collection c2': 1, 'tag core': 2 };
		const count = (kind: string, id: string) => held[`${kind} ${id}`] ?? 0;
		const c = { areas: true, areaList: areas, collections, archived: true, column: { tags: ['core', 'legs'], count } };
		const s = viewState.parse({ collection: 'c1', tags: ['core'] });
		const what = libraryWords(s, c)[0];
		const of = (value: string) => what.options.find((o) => o.value === value);
		expect(of('more:a:a1')).toMatchObject({ note: '4 Tasks', group: 'Areas' });
		expect(of('more:c:c1')).toMatchObject({ label: 'in Gym', checked: true, note: '3 Tasks', group: 'Collections' });
		expect(of('more:c:c2')).toMatchObject({ label: 'in Gym › Legs', checked: false, note: '1 Task' });
		expect(of('more:t:core')).toMatchObject({ label: 'tagged core', checked: true, note: '2 Tasks' });
		// One Collection at a time, and pressed again it is let go; every tag that is on must match.
		expect(what.pick('more:c:c2')).toMatchObject({ collection: 'c2', tags: ['core'] });
		expect(what.pick('more:c:c1')).toMatchObject({ collection: null });
		expect(what.pick('more:t:legs')).toMatchObject({ tags: ['core', 'legs'], collection: 'c1' });
		expect(what.pick('more:t:core')).toMatchObject({ tags: [] });
		// With the column beside the list, the words leave both to it.
		expect(libraryWords(s, { ...c, column: undefined })[0].options.some((o) => /^more:[ct]:/.test(o.value))).toBe(false);
	});
	it('Library and History read theirs', () => {
		expect(sentence(libraryWords(viewState.parse({ group: 'area', sort: 'name' }), { areas: true }))).toBe('every Task, by Area, by name.');
		const h = historyWords(viewState.parse({ sort: 'newest', status: 'slip', habit: 'h1' }), { areas, habits: [{ id: 'h1', name: 'Less coffee' }], values: false, setValues: () => {} });
		expect(sentence(h)).toBe('only slips for Less coffee, newest first, without values.');
		expect(h[0].pick('more:h:')).toMatchObject({ habit: null, status: 'slip' });
	});
});
