// The swarm round 7 bugs of private habits: while they are hidden behind the passcode, no page's data holds a name, a
// word, a number or an identity of theirs, in any shape; nothing saved from such a page loses their part of it; and a key
// without private access neither reads nor changes them through something it may see.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { authSession, habit, occurrence, task } from './db/schema';
import { createAccount, sessionIdOf } from './auth';
import { getStats } from './stats';
import { getViews, saveSettings } from './settings';
import { listIdentities } from './repo/identities';
import { listAreas } from './repo/areas';
import { changeViews } from './views';
import { identityNames, type ViewSettings } from '#lib/views.ts';
import { listCollections } from './repo/collections';
import { userToday } from './today';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { runAgreed } from './core/agreed';
import { actorForKey, createKey } from './core/tokens';
import { hidePrivate, makePasscode, privacyOf, showPrivate } from './private-lock';
import { keepWithheld, names, planOf, withhold } from './withhold';
import { shareFile } from './share';

let me: string;
let app: Actor;
let ai: Actor;
let token: string;
let today: string;
const day = (n: number) => addDays(today, n);
type Row = Record<string, unknown>;
const run = (a: Actor, name: string, input: unknown = {}) => runAgreed(a, name, input) as Row;
const idOf = (name: string) => db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, name))).get()!.id;
const taskOf = (name: string) => db.select({ id: task.id }).from(task).where(and(eq(task.accountId, me), eq(task.name, name))).get()!.id;
const locals = (shown = false) => {
	const p = privacyOf(me, token, undefined);
	return { account: { id: me, username: 'round7-private' }, privacy: shown ? { ...p, shown, locked: new Set() } : p } as unknown as App.Locals;
};

/** Words and numbers only the private habits have. */
const SECRET = ['Quit smoking', 'Therapy homework', 'Evening pills', 'Zoloft 50', 'Zoloft 100', 'Distress', '8.274', 'On the porch', 'I am a non-smoker', 'Recovery circle', 'I drink a glass of water'];
const leaks = (v: unknown) => SECRET.filter((w) => JSON.stringify(v, (_, x) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x)).includes(w));

const LOADS = import.meta.glob('../../routes/**/+page.server.ts');
const ENDPOINTS = import.meta.glob('../../routes/**/+server.ts');

/** Load one of the app's pages as the browser would, private habits hidden. */
async function page(route: string, path: string, params: Row = {}) {
	const { load } = (await LOADS[`../../routes/(app)/${route}+page.server.ts`]()) as { load: (e: unknown) => unknown };
	const e = { locals: locals(), params, url: new URL(path, 'http://x'), cookies: { get: () => undefined, set() {}, delete() {} }, request: new Request('http://x/'), depends() {}, untrack: (f: () => unknown) => f(), parent: async () => ({}), setHeaders() {} };
	return load(e);
}
/** Post JSON to one of its endpoints. */
async function post(route: string, body: unknown, params: Row = {}, method: 'POST' | 'PATCH' = 'POST', shown = false) {
	const mod = (await ENDPOINTS[`../../routes/${route}+server.ts`]()) as Record<string, (e: unknown) => Promise<Response>>;
	return mod[method]({ locals: locals(shown), params, url: new URL('http://x/'), cookies: { get: () => undefined }, request: new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) });
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('round7-private', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
	const every = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	const startDate = day(-10);
	run(app, 'setup', {
		apply: true,
		changes: [
			{ op: 'area', area: 'Recovery circle' },
			{ op: 'identity', identity: 'I am a non-smoker' },
			{ op: 'add_task', key: 'z50', task: { name: 'Zoloft 50', metrics: [{ name: 'Distress', type: 'number', unit: '' }] } },
			{ op: 'add_task', key: 'z100', task: { name: 'Zoloft 100', metrics: [{ name: 'Distress', type: 'number', unit: '' }] } },
			{ op: 'add_task', key: 'run', task: { name: 'Run', metrics: [{ name: 'Km', type: 'number', unit: '' }] } },
			{ op: 'add_task', key: 'bench', task: { name: 'Bench press', metrics: [{ name: 'Weight', type: 'number', unit: '' }] } },
			{ op: 'add_habit', key: 'th', habit: { name: 'Therapy homework', direction: 'build', private: true, startDate, areaId: 'Recovery circle', schedule: every, variants: [{ name: 'Default', slots: [{ taskId: 'z50' }] }] } },
			{ op: 'add_habit', key: 'qs', habit: { name: 'Quit smoking', direction: 'break', private: true, startDate, identityIds: ['I am a non-smoker'], ifThen: { when: 'I want one', then: 'I drink a glass of water' } } },
			{ op: 'add_habit', key: 'jog', habit: { name: 'Jog', direction: 'build', startDate, schedule: every, variants: [{ name: 'Default', slots: [{ taskId: 'run' }] }] } },
			{ op: 'add_habit', key: 'rt', habit: { name: 'Shutdown', direction: 'build', startDate, schedule: every, variants: [{ name: 'Default', slots: [] }] } },
			{ op: 'add_habit', habit: { name: 'Lights out', direction: 'build', startDate, parentId: 'rt', schedule: every } },
			{ op: 'add_habit', key: 'ep', habit: { name: 'Evening pills', direction: 'build', private: true, startDate, parentId: 'rt', schedule: every, variants: [{ name: 'Default', slots: [{ taskId: 'z100' }] }] } },
			{ op: 'add_habit', key: 'ds', habit: { name: 'Doomscrolling', direction: 'break', startDate, ifThen: { when: 'I open the app', then: 'I do this', habitId: 'th' } } },
			{ op: 'collection', set: { name: 'Mixed', tasks: ['z50', 'bench'] } },
			{ op: 'measure', set: { name: 'Twice', formula: '[Distress] * 2' } },
			{ op: 'save_template', habit: 'Quit smoking' }
		]
	});
	run(app, 'log_value', { habit: 'Therapy homework', date: day(-3), field: 'Distress', value: 8.274 });
	run(app, 'log_value', { habit: 'Evening pills', date: day(-3), field: 'Distress', value: 8.274 });
	run(app, 'log_slip', { habit: 'Quit smoking', date: day(-4), notes: 'On the porch' });
	run(app, 'log_craving', { habit: 'Quit smoking' });
	run(app, 'log_value', { habit: 'Jog', date: day(-3), field: 'Km', value: 5 });
	const k = createKey(me, { name: 'AI', scopes: ['read', 'log', 'notes', 'edit'], habitIds: null });
	if ('error' in k) throw new Error(k.error);
	ai = actorForKey(k.secret)!;
	await makePasscode(me, 'secret-1');
	token = 'round7';
	db.insert(authSession).values({ id: sessionIdOf(token), accountId: me, expiresAt: new Date(Date.now() + 86_400_000) }).run();
});

describe('while private habits are hidden, no page holds anything of theirs', () => {
	const PAGES: [string, string, () => Row][] = [
		['', '/', () => ({})],
		['habits/', '/habits', () => ({})],
		['library/', '/library', () => ({})],
		['history/', '/history', () => ({})],
		['history/', '/history?notes', () => ({})],
		['stats/', '/stats', () => ({})],
		['stats/insights/', '/stats/insights', () => ({})],
		['identities/', '/identities', () => ({})],
		['settings/', '/settings', () => ({})],
		['habits/[id]/', '/habits/x', () => ({ id: idOf('Doomscrolling') })],
		['habits/[id]/', '/habits/x', () => ({ id: idOf('Shutdown') })],
		['habits/[id]/stats/', '/habits/x/stats', () => ({ id: idOf('Shutdown') })],
		['library/[id]/', '/library/x', () => ({ id: taskOf('Run') })]
	];
	it.each(PAGES)('%s %s', async (route, path, params) => {
		expect(leaks(await page(route, path, params()))).toEqual([]);
	});

	it('a search of History finds none of their days, and says back what was typed', async () => {
		for (const q of ['smok', 'porch', 'Quit smoking']) {
			const r = (await page('history/', `/history?q=${encodeURIComponent(q)}`)) as { q: string; history: unknown[] };
			expect([r.q, r.history]).toEqual([q, []]);
		}
	});

	it('a view kept to an identity only a hidden habit has says no word of it, and is saved back as it was', async () => {
		const statement = 'I am a non-smoker';
		changeViews(me, { op: 'update', page: 'habits', state: { identity: statement } });
		const { views } = (await page('habits/', '/habits')) as { views: ViewSettings };
		const state = views.defaults.habits!;
		expect(state.identity).toBeNull();
		expect(leaks(views)).toEqual([]);
		expect((await post('api/views/', { op: 'update', page: 'habits', state })).status).toBe(200);
		expect(getViews(me).defaults.habits!.identity).toBe(listIdentities(me).find((i) => i.statement === statement)!.id);
		expect(identityNames(getViews(me), listIdentities(me)).defaults.habits!.identity).toBe(statement);
	});

	it('the Gallery keeps its own words, and says nothing of a hidden habit of the same name', async () => {
		const g = (await page('gallery/', '/gallery')) as { items: { slug: string; name: string }[]; yours: unknown[] };
		expect(g.items.find((x) => x.slug === 'quit-smoking')?.name).toBe('Quit smoking');
		expect(g.yours).toEqual([]);
		const t = (await page('gallery/[slug]/', '/gallery/quit-smoking', { slug: 'quit-smoking' })) as { template: { name: string }; habitNames: string[] };
		expect(t.template.name).toBe('Quit smoking');
		expect(t.habitNames).not.toContain('quit smoking');
		expect(t.habitNames).toContain('jog');
	});

	it('a habit whose Instead is a hidden one still opens, its own words kept', async () => {
		const r = (await page('habits/[id]/', '/habits/x', { id: idOf('Doomscrolling') })) as { habit: { ifThen: Row } };
		expect(r.habit.ifThen).toMatchObject({ when: 'I open the app', then: 'I do this' });
	});
});

describe('what a page saves while they are hidden keeps their part', () => {
	it('a list of ids sent back whole', () => {
		const l = locals();
		const [a, b, z] = [taskOf('Bench press'), taskOf('Run'), taskOf('Zoloft 50')];
		expect(keepWithheld(l, [a, z, b], [b, a])).toEqual([b, a, z]);
		expect(keepWithheld(l, [z, a], [a, b])).toEqual([z, a, b]);
		expect(keepWithheld({ ...l, privacy: privacyOf('nobody', undefined, undefined) } as App.Locals, [z, a], [a])).toEqual([a]);
	});

	it("a Collection's Tasks, and Today's order", async () => {
		const c = listCollections(me).find((x) => x.name === 'Mixed')!;
		const { actions } = await import('../../routes/(app)/library/collections/[id]/+page.server');
		const body = new FormData();
		body.set('payload', JSON.stringify({ set: { taskIds: [taskOf('Bench press'), taskOf('Run')] } }));
		await (actions.patch as unknown as (e: unknown) => Promise<unknown>)({ locals: locals(), params: { id: c.id }, url: new URL('http://x/'), request: new Request('http://x/', { method: 'POST', body }) });
		expect(new Set(listCollections(me).find((x) => x.id === c.id)!.taskIds)).toEqual(new Set([taskOf('Zoloft 50'), taskOf('Bench press'), taskOf('Run')]));

		const [th, jog, ds] = ['Therapy homework', 'Jog', 'Doomscrolling'].map(idOf);
		await post('api/views/', { op: 'patch', today: { order: [jog, th, ds] } });
		const r = await post('api/views/', { op: 'patch', today: { order: [ds, jog] } });
		expect(await r.text()).not.toContain(th);
		expect(getViews(me).today.order).toEqual([ds, jog, th]);
	});

	describe('views kept to one, or to an Area or identity only they have', () => {
		const NAMES = ['Porch days', 'Circle only', 'Clean mornings'];
		const names = (v: ViewSettings) => v.saved.map((s) => s.name);
		const said = (v: unknown) => [...NAMES, 'I am long gone'].filter((n) => JSON.stringify(v).includes(n));
		const mine = () => getViews(me);
		const viewId = (name: string) => mine().saved.find((s) => s.name === name)!.id;
		const area = (name: string) => listAreas(me).find((a) => a.name === name)!.id;
		type Back = { id: string; views: ViewSettings; previous?: ViewSettings };
		/** A change from a page they are hidden from. */
		const change = async (body: Row) => {
			const r = (await (await post('api/views/', body)).json()) as Back;
			expect([...said(r), ...leaks(r)], JSON.stringify(body)).toEqual([]);
			return r;
		};
		/** The same, sent once they show: an Undo pressed after the passcode. */
		const changeShown = async (body: Row) => (await (await post('api/views/', body, {}, 'POST', true)).json()) as Back;
		const opened = async (route: string) => (await page(`${route}/`, `/${route}`)) as { views: ViewSettings; initial: Row; block: Row };
		let quit: string;
		let before: ViewSettings;

		beforeAll(() => {
			quit = idOf('Quit smoking');
			before = mine();
		});
		beforeEach(() => {
			changeViews(me, { op: 'restore', views: { ...before, saved: [], open: {}, active: {} } });
			const save = (page: string, name: string, state: Row) => changeViews(me, { op: 'save', page, name, state });
			save('history', 'Porch days', { habit: quit });
			save('history', 'Jog days', { habit: idOf('Jog') });
			save('history', 'Slips', { status: 'slip' });
			save('habits', 'Circle only', { areas: [area('Recovery circle')] });
			save('today', 'Clean mornings', { identity: 'I am a non-smoker' });
			changeViews(me, { op: 'update', page: 'history', view: 'default', state: { habit: quit, sort: 'oldest' } });
			changeViews(me, { op: 'update', page: 'habits', view: 'default', state: { areas: [area('Recovery circle')], identity: listIdentities(me).find((i) => i.statement === 'I am a non-smoker')!.id } });
			changeViews(me, { op: 'select', page: 'habits', view: 'default' });
			changeViews(me, { op: 'select', page: 'history', view: viewId('Porch days') });
			changeViews(me, { op: 'open', page: 'today', value: viewId('Clean mornings') });
			changeViews(me, { op: 'patch', today: { days: { habit: quit } } });
		});
		afterAll(() => void changeViews(me, { op: 'restore', views: before }));

		it('are on no page, which opens on its Default as if that were kept to none', async () => {
			// An identity deleted since: nothing says any more whether only a private habit had it.
			changeViews(me, { op: 'update', page: 'today', view: 'default', state: { identity: 'I am long gone' } });
			for (const [route, path] of [['', '/'], ['habits/', '/habits'], ['library/', '/library'], ['history/', '/history'], ['settings/', '/settings']]) {
				const data = (await page(route, path)) as Row;
				expect([...said(data), ...leaks(data)], path).toEqual([]);
			}
			const h = await opened('history');
			expect(names(h.views)).toEqual(['Jog days', 'Slips']);
			expect(h.initial).toMatchObject({ habit: null, sort: 'oldest' });
			expect(h.block).toMatchObject({ habit: null });
			expect((await opened('habits')).initial).toMatchObject({ areas: [], identity: null });
		});

		it('stay as they were, whatever the page saves', async () => {
			const kept = () => ({ saved: mine().saved, open: mine().open, active: mine().active, history: mine().defaults.history.habit, habits: [mine().defaults.habits.areas, mine().defaults.habits.identity], days: mine().today.days.habit });
			const at = kept();
			const history = (await opened('history')).initial;
			await change({ op: 'update', page: 'history', view: 'default', state: { ...history, sort: 'newest' } });
			await change({ op: 'update', page: 'history', state: { ...history, status: 'done' } });
			expect(mine().defaults.history).toMatchObject({ status: 'done' });
			await change({ op: 'update', page: 'habits', view: 'default', state: { ...(await opened('habits')).initial, sort: 'name' } });
			// Reset view, which starts afresh.
			await change({ op: 'update', page: 'habits', view: 'default', state: {} });
			await change({ op: 'patch', today: { days: { show: 'month' } } });
			expect(kept()).toEqual(at);
			for (const body of [{ op: 'select', page: 'history', view: viewId('Porch days') }, { op: 'delete', id: viewId('Circle only') }]) await expect(post('api/views/', body)).rejects.toMatchObject({ status: 403 });
		});

		it.each([['while they are hidden', change], ['once they show', changeShown]])('an Undo %s puts back what a page never saw', async (_, undo) => {
			// Another habit picked in the page's Default, and in the days block.
			const { initial, block } = await opened('history');
			await change({ op: 'update', page: 'history', view: 'default', state: { ...initial, habit: idOf('Jog') } });
			await change({ op: 'patch', today: { days: { habit: idOf('Jog') } } });
			expect([mine().defaults.history.habit, mine().today.days.habit]).toEqual([idOf('Jog'), idOf('Jog')]);
			await undo({ op: 'update', page: 'history', view: 'default', state: initial });
			await undo({ op: 'patch', today: { days: { habit: block.habit, withheld: block.withheld } } });
			expect([mine().defaults.history.habit, mine().today.days.habit]).toEqual([quit, quit]);
			// What Today opens with.
			const { open } = (await opened('history')).views;
			await change({ op: 'open', page: 'today', value: 'default' });
			await undo({ op: 'open', page: 'today', value: open.today });
			expect(mine().open.today).toBe(viewId('Clean mornings'));
			// A layout switch, which sends every view back; also from Start clean, which clears the Defaults.
			for (const keep of [true, false]) {
				changeViews(me, { op: 'patch', today: { order: [idOf('Jog'), quit, idOf('Doomscrolling')], headlineFor: { [quit]: 'none' } } });
				const at = mine();
				const { previous } = await change({ op: 'template', id: 'minimal', keep });
				await undo({ op: 'restore', views: previous });
				expect(mine()).toEqual(at);
			}
			// A view deleted goes back between the ones it stood between.
			const at = names(mine());
			const { saved } = (await opened('history')).views;
			await change({ op: 'delete', id: viewId('Jog days') });
			await change({ op: 'undelete', view: saved[0], index: 0 });
			expect(names(mine())).toEqual(at);
		});

		it('a view made from such a Default is kept to nothing of theirs, so the page can name it and change it', async () => {
			for (const p of ['habits', 'history']) {
				const { id } = await change({ op: 'save', page: p, name: 'New view', state: (await opened(p)).initial });
				await change({ op: 'rename', id, name: `Mine on ${p}` });
				expect(mine().saved.find((s) => s.id === id)).toMatchObject({ name: `Mine on ${p}`, state: { habit: null, areas: [], identity: null } });
				expect(names((await opened(p)).views)).toContain(`Mine on ${p}`);
			}
		});

		it('a mark is never stored', async () => {
			await change({ op: 'update', page: 'history', view: viewId('Slips'), state: { ...(await opened('history')).initial } });
			await change({ op: 'update', page: 'history', view: 'default', state: (await opened('history')).initial });
			await change({ op: 'patch', today: { days: { habit: null, withheld: `h${quit}` } } });
			expect(JSON.stringify(mine())).not.toContain('withheld');
			expect(mine().saved.find((s) => s.name === 'Slips')!.state.habit).toBeNull();
		});
	});

	it('a board with a card about one is not deleted, since its Undo could not bring that card back', async () => {
		const add = (await (await post('api/stats/', { op: 'board.add', name: 'Mine' })).json()) as { id: string };
		run(app, 'setup', { apply: true, changes: [{ op: 'stats', change: { op: 'card.save', where: { board: add.id }, card: { source: 'field', fields: ['Distress'], title: 'Mood card' } } }] });
		expect(getStats(me).boards.find((b) => b.id === add.id)?.cards).toHaveLength(1);
		expect(leaks(await page('stats/', `/stats?board=${add.id}`))).toEqual([]);
		expect(((await page('stats/', `/stats?board=${add.id}`)) as { items: unknown[] }).items).toEqual([]);
		await expect(post('api/stats/', { op: 'board.delete', id: add.id })).rejects.toMatchObject({ status: 403 });
	});

	it('no line of a hidden habit changes without the passcode, nor a slip is logged', async () => {
		const id = idOf('Quit smoking');
		await expect(post('api/habits/[id]/', { private: false }, { id }, 'PATCH')).rejects.toMatchObject({ status: 403 });
		const { actions } = await import('../../routes/(app)/+page.server');
		const body = new FormData();
		body.set('habit', id);
		const r = await (actions.slip as unknown as (e: unknown) => Promise<unknown>)({ locals: locals(), params: {}, url: new URL('http://x/'), cookies: { get: () => undefined }, request: new Request('http://x/', { method: 'POST', body }) });
		expect(r).toMatchObject({ status: 403 });
	});
});

describe('a key made while they are hidden', () => {
	const make = async (l: App.Locals, ...scopes: string[]) => {
		const { actions } = await import('../../routes/(app)/settings/+page.server');
		const body = new FormData();
		body.set('name', 'Made in Settings');
		for (const s of scopes) body.append('scope', s);
		return (await (actions.createKey as unknown as (e: unknown) => Promise<unknown>)({ locals: l, params: {}, url: new URL('http://x/settings'), cookies: { get: () => undefined }, request: new Request('http://x/', { method: 'POST', body }) })) as Row;
	};
	it('can’t be one that sees them', async () => {
		expect(await make(locals(), 'read', 'private')).toMatchObject({ status: 403 });
		expect(await make(locals(), 'read')).toHaveProperty('created');
	});
	it('can be once they show', async () => {
		const shown = await showPrivate(me, token, 'secret-1');
		if (!shown.ok) throw new Error('not shown');
		expect(await make({ ...locals(), privacy: privacyOf(me, token, shown.token) } as App.Locals, 'read', 'private')).toHaveProperty('created');
		hidePrivate(shown.token);
	});
});

describe('a template', () => {
	it('that names a hidden habit is known by its words', () => {
		const plan = planOf(locals());
		expect(names(plan, { name: 'Quit smoking' })).toBe(true);
		// Asked again: the patterns start from the beginning each time.
		expect(names(plan, { name: 'Quit smoking' })).toBe(true);
		expect(names(plan, { name: 'Read' })).toBe(false);
		expect(withhold(plan, { a: 'Quit smoking' }).a).not.toBe('Quit smoking');
	});

	it('made from a routine leaves out the private habit inside it, for a key without private access', () => {
		const t = run(ai, 'setup_read', { ref: 'habit:Shutdown', as: 'template' });
		expect(leaks(t)).toEqual([]);
		expect(JSON.stringify(t)).toContain('Lights out');
		// The app itself has everything.
		expect(leaks(shareFile(me, idOf('Shutdown')))).toContain('Evening pills');
	});
});

describe('a key without private access', () => {
	const occ = (name: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, idOf(name)), eq(occurrence.date, date))).get();

	it('reads no Task, field, Area, identity or measure only private habits have, also one taken out of the plan since', () => {
		run(app, 'setup', { apply: true, changes: [{ op: 'edit_habit', habit: 'Therapy homework', set: { variants: [{ name: 'Default', slots: [{ taskId: taskOf('Zoloft 100') }] }] } }] });
		for (const [name, input] of [['describe', {}], ['setup_read', { ref: 'settings' }], ['setup_read', { ref: 'stats' }], ['setup_read', { ref: 'habits' }], ['analysis_options', {}]] as const)
			// Saved templates belong to no habit, so a key still reads their names (docs/integrations.md).
			expect(leaks({ ...run(ai, name, input), myTemplates: null }), name).toEqual([]);
		expect(() => run(ai, 'series', { source: 'field', fields: ['Distress'], days: 30 })).toThrow(/No field called/);
		expect(() => run(ai, 'log_plan', { habit: 'Jog', do: 'swap', slot: '1', task: 'Zoloft 100' })).toThrow(/No Task called/);
	});

	it('changes nothing of one through its routine', () => {
		const was = occ('Evening pills', day(-3));
		run(ai, 'log_undo', { habit: 'Shutdown', date: day(-3), clear: true });
		run(ai, 'log_done', { habit: 'Shutdown', date: day(-2) });
		// The routine isn't skipped whole, and the answer says why without the name.
		const skipped = run(ai, 'log_skip', { habit: 'Shutdown', date: day(-1) });
		expect(skipped).toMatchObject({ status: 'missed', left: [{ habit: 'A private habit', at: null }] });
		expect(leaks(skipped)).toEqual([]);
		expect(occ('Evening pills', day(-3))).toEqual(was);
		expect(occ('Lights out', day(-2))?.status).toBe('done');
		expect([day(-2), day(-1)].map((d) => occ('Evening pills', d)?.status ?? 'missed')).toEqual(['missed', 'missed']);
	});
});

describe('a page that takes a name, or answers a tap, while they are hidden', () => {
	it('a template read from a file is not said to be there already', async () => {
		const d = (await page('habits/import/', '/habits/import')) as { libraryNames: string[]; habitNames: string[]; areaNames: string[] };
		const said = [...d.libraryNames, ...d.habitNames, ...d.areaNames];
		expect(said.length).toBeGreaterThan(0);
		expect(said.filter((n) => SECRET.some((w) => w.toLowerCase() === n))).toEqual([]);
		// Nor a made-up name in place of one, which would tell how many there are.
		expect(d.habitNames.length).toBe(db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.archived, false))).all().filter((h) => !planOf(locals())!.ids.has(h.id)).length);
	});
	it('a quick link by a name asks for the passcode, whether or not one has it', async () => {
		const to = (name: string) => page('q/[habit]/', `/q/${encodeURIComponent(name)}?value=1`, { habit: name }).then(() => null, (e: { location?: string }) => e.location);
		const slips = () => (run(app, 'habit_summary', { habit: idOf('Quit smoking') }) as { slips?: unknown }).slips;
		const before = JSON.stringify(slips());
		expect(await to('Quit')).toMatch(/^\/private\?to=/);
		expect(await to('Surfing')).toMatch(/^\/private\?to=/);
		const mod = (await ENDPOINTS['../../routes/(app)/q/[habit]/+server.ts']()) as Record<string, (e: unknown) => Promise<Response>>;
		const get = (name: string) => mod.GET({ locals: locals(), params: { habit: name }, url: new URL(`http://x/q/x?value=1`), cookies: { get: () => undefined }, request: new Request('http://x/') });
		const [a, b] = [await get('Quit'), await get('Surfing')];
		expect([a.status, b.status]).toEqual([403, 403]);
		expect(await a.text()).toBe(await b.text());
		expect(JSON.stringify(slips())).toBe(before);
	});
	it('Clear the log and Undo answer with the id of a copy, not with what the log held', async () => {
		const id = idOf('Therapy homework');
		run(app, 'log_done', { habit: id, extra: true });
		run(app, 'write_log_note', { habit: id, text: 'On the porch, 8.274' });
		const { actions } = await import('../../routes/(app)/+page.server');
		const send = async (name: string, fields: Record<string, string>) => {
			const body = new FormData();
			for (const [k, v] of Object.entries(fields)) body.set(k, v);
			return (actions[name] as unknown as (e: unknown) => Promise<Row>)({ request: new Request('http://x/', { method: 'POST', body }), locals: locals(), params: {}, cookies: { get: () => undefined }, url: new URL('http://x/') });
		};
		const o = () => db.select().from(occurrence).where(and(eq(occurrence.habitId, id), eq(occurrence.date, today))).get()!;
		const r = await send('clear', { occurrence: o().id });
		expect(leaks(r)).toEqual([]);
		expect(JSON.stringify(r)).not.toContain('values');
		await send('restore', { copy: (r.cleared as { copy: string }).copy });
		expect(o().notes).toBe('On the porch, 8.274');
	});
});
