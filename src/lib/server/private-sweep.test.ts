// While private habits are hidden behind the passcode, nothing the account wrote about them is on any page. The private
// habits here hold one of everything someone can name or write, each with a word of its own that starts with Zq, and every
// page there is gets loaded: a page added later is looked at too.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { area, authSession, collection, collectionTask, entry, habit, identity, metric, occurrence, task } from './db/schema';
import { createAccount, sessionIdOf } from './auth';
import { getGroupings, getViews, saveSettings } from './settings';
import { ensureToday, userToday } from './today';
import { trash } from './trash';
import { changeStats } from './stats-change';
import { getStats } from './stats';
import { changeViews } from './views';
import { appActor, type Actor } from './core/actor';
import { runAgreed } from './core/agreed';
import { actorForKey, createKey, revokeKey } from './core/tokens';
import { doneOcc } from './core/log';
import { tapActor } from './core/http';
import { makePasscode, privacyOf } from './private-lock';
import { pagesToKeep } from './keeping';
import { keepShared, shareContext, shareStartFor } from './share';
import { addDays } from '#lib/engine/dates.ts';
import { makeCard, type StatCardInput } from '#lib/stats/model.ts';
import type { ScheduleForm } from '#lib/forms.ts';
import { emptyState } from '#lib/views.ts';
import { shareForm, type ShareForm } from '#lib/share.ts';

let me: string;
let app: Actor;
let token: string;
let today: string;
type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAgreed(app, name, input) as Row;
const idIn = (t: typeof habit | typeof task | typeof area | typeof collection, name: string) => db.select({ id: t.id }).from(t).where(and(eq(t.accountId, me), eq(t.name, name))).get()!.id;
const locals = () => ({ account: { id: me, username: 'private-sweep' }, privacy: privacyOf(me, token, undefined) }) as unknown as App.Locals;
/** Made of random letters, which could be any word. */
const RANDOM = ['vapidKey', 'hint'];
/** A card the app made by itself: its id is worked out from the ids of what it shows, so its letters are as random (stats/auto.ts). */
const MADE_ID = /^auto-[0-9a-z]+$/;
/** Where in the data a word of theirs stands: "keys.0.name: Zqkey". */
function words(v: unknown, at = ''): string[] {
	const found = (s: string) => [...s.matchAll(/Zq[a-z]+|77\.31/gi)].map((m) => `${at}: ${m[0]}`);
	if (typeof v === 'string' || typeof v === 'number') return MADE_ID.test(String(v)) ? [] : found(String(v));
	if (!v || typeof v !== 'object') return [];
	const parts = v instanceof Map ? [...v] : v instanceof Set ? [...v].map((x, i) => [i, x]) : Object.entries(v);
	return parts.flatMap(([k, x]) => RANDOM.includes(String(k)) ? [] : [...found(String(k)), ...words(x, at ? `${at}.${String(k)}` : String(k))]);
}

const LOADS = import.meta.glob(['../../routes/**/+page.server.ts', '../../routes/**/+layout.server.ts']) as Record<string, () => Promise<{ load?: (e: unknown) => unknown }>>;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('private-sweep', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
	const every = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	const startDate = addDays(today, -10);
	run('setup', {
		apply: true,
		changes: [
			{ op: 'area', area: 'Zqarea' },
			{ op: 'area', area: 'Health' },
			{ op: 'identity', identity: 'I am Zqidentity' },
			{ op: 'add_task', key: 'pill', task: { name: 'Zqtask', notes: 'Zqtasknote', areaId: 'Zqarea', tags: [{ name: 'Zqtag', level: 1 }], metrics: [{ name: 'Zqfield', type: 'number', unit: 'Zqunit' }, { name: 'Minutes', type: 'number', unit: 'min' }, { name: 'Zqwords', type: 'text', starter: 'Zqstarter', prompts: ['Zqprompt'] }] } },
			{ op: 'add_task', key: 'walk', task: { name: 'Walk', metrics: [{ name: 'Km', type: 'number', unit: '' }, { name: 'How it went', type: 'text' }] } },
			{ op: 'add_habit', key: 'grp', habit: { name: 'Day', direction: 'build', startDate, schedule: { kind: 'group', target: null, minimum: null } } },
			{
				op: 'add_habit',
				key: 'meds',
				habit: {
					name: 'Zqhabit',
					notes: 'Zqnotes',
					direction: 'build',
					private: true,
					startDate,
					parentId: 'grp',
					areaId: 'Zqarea',
					identityIds: ['I am Zqidentity'],
					schedule: every,
					cue: { time: '21:00', place: 'Zqplace', afterText: 'Zqafter' },
					levels: { enabled: true, minimum: 'Zqminimum', target: 'Zqtarget', stretch: 'Zqstretch' },
					bundle: { reward: 'Zqbundle' },
					reward: { celebrate: true, message: 'Zqmessage', jar: { amount: 1, unit: 'EUR', goal: 'Zqjar' } },
					reframe: 'Zqreframe',
					prep: ['Zqprep'],
					variants: [{ name: 'Zqvariant', slots: [{ taskId: 'pill' }, { taskId: 'walk' }] }]
				}
			},
			{ op: 'add_habit', key: 'vice', habit: { name: 'Zqvice', direction: 'break', private: true, startDate, areaId: 'Zqarea', ifThen: { when: 'Zqwhen', then: 'Zqthen' }, slipMeans: 'Zqmeans', triggers: [{ name: 'Zqtrigger' }] } },
			{ op: 'add_habit', key: 'pgrp', habit: { name: 'Zqgroup', direction: 'build', private: true, startDate, schedule: { kind: 'group', target: null, minimum: null } } },
			{ op: 'add_habit', habit: { name: 'Zqinner', direction: 'build', startDate, parentId: 'pgrp', schedule: every, variants: [{ name: 'Default', slots: [] }] } },
			{ op: 'add_habit', key: 'old', habit: { name: 'Zqarchived', direction: 'build', private: true, startDate, schedule: every, variants: [{ name: 'Default', slots: [] }] } },
			{ op: 'archive', habit: 'old' },
			{ op: 'add_habit', key: 'gone', habit: { name: 'Zqdeleted', direction: 'build', private: true, startDate, schedule: every, variants: [{ name: 'Default', slots: [] }] } },
			{ op: 'add_habit', key: 'walking', habit: { name: 'Walking', direction: 'build', startDate, parentId: 'grp', areaId: 'Health', schedule: every, cue: { afterHabitId: 'meds' }, variants: [{ name: 'Default', slots: [{ taskId: 'walk' }] }] } },
			{ op: 'add_habit', key: 'scroll', habit: { name: 'Scrolling', direction: 'break', startDate, ifThen: { when: 'I open it', then: 'I stop', habitId: 'meds' } } },
			{ op: 'collection', set: { name: 'Zqcollection', tasks: ['pill'] } },
			{ op: 'collection', set: { name: 'Zqsmart', filter: { tags: ['Zqtag'], areaId: null, text: '' } } },
			{ op: 'collection', set: { name: 'Zqsmartarea', filter: { tags: [], areaId: 'Zqarea', text: '' } } },
			{ op: 'collection', set: { name: 'Mixed', tasks: ['pill', 'walk'] } },
			{ op: 'measure', set: { name: 'Zqmeasure', formula: '[Zqfield] * 2' } },
			{ op: 'pause', habit: 'Zqvice', from: today, to: addDays(today, 2), note: 'Zqpause' },
			{ op: 'save_template', habit: 'Zqhabit', name: 'Zqtemplate', description: 'Zqdescription' },
			{ op: 'view', change: { op: 'save', page: 'history', name: 'Zqview', state: { habit: 'meds' } } },
			{ op: 'view', change: { op: 'save', page: 'library', name: 'Zqviewtag', state: { tags: ['Zqtag'] } } },
			{ op: 'pin', habit: 'Zqhabit' }
		]
	});
	run('log_value', { habit: 'Zqhabit', date: addDays(today, -1), field: 'Zqfield', value: 77.31 });
	run('log_value', { habit: 'Zqhabit', date: addDays(today, -1), field: 'Km', value: 77.31 });
	run('log_value', { habit: 'Zqhabit', date: addDays(today, -1), field: 'How it went', value: 'Zqsaid' });
	run('write_log_note', { habit: 'Zqhabit', date: addDays(today, -1), text: 'Zqlognote' });
	run('log_slip', { habit: 'Zqvice', date: addDays(today, -4), notes: 'Zqslip', place: 'Zqslipplace' });
	run('log_craving', { habit: 'Zqvice' });
	run('log_value', { habit: 'Walking', date: addDays(today, -1), field: 'Km', value: 5 });
	trash(me, 'habit', idIn(habit, 'Zqdeleted'), today);
	changeStats(me, { op: 'last', id: getStats(me).boards[0]?.id ?? 'none' });
	const field = db.select({ id: metric.id }).from(metric).where(eq(metric.name, 'Zqfield')).get()!.id;
	const board = (name: string, filter: Row, cards: Omit<StatCardInput, 'id'>[] = []) => {
		const id = changeStats(me, { op: 'board.add', name }).id!;
		changeStats(me, { op: 'board.patch', id, filter: filter as never });
		for (const card of cards) changeStats(me, { op: 'card.save', where: { board: id }, card: makeCard(card) });
	};
	board('Zqboardhabit', { habit: idIn(habit, 'Zqhabit') });
	board('Zqboardarea', { areas: [idIn(area, 'Zqarea')] });
	board('Zqboardtag', { tags: ['Zqtag'] });
	board('Zqboardidentity', { identity: db.select({ id: identity.id }).from(identity).where(eq(identity.accountId, me)).get()!.id });
	board('Zqboardcards', {}, [{ title: 'Zqcard', what: { source: 'field', metrics: [field] }, perLog: 'value' }]);
	board('All of it', {}, [
		{ title: 'Kept' },
		{ title: 'Zqcardhabit', filter: { habits: [idIn(habit, 'Zqhabit')] } },
		{ title: 'Zqcardarea', filter: { areas: [idIn(area, 'Zqarea')] } },
		{ title: 'Zqcardtag', filter: { tags: ['Zqtag'] } }
	]);
	for (const id of ['Zqcollection', 'Zqsmart'].map((n) => idIn(collection, n))) changeViews(me, { op: 'save', page: 'library', name: 'Zqviewcollection', state: { ...emptyState(), collection: id } });
	changeViews(me, { op: 'update', page: 'library', view: 'default', state: { ...emptyState(), tags: ['Zqtag'] } });
	const walking = idIn(habit, 'Walking');
	const theirs = { title: 'Zqtabcard', filter: { habits: [idIn(habit, 'Zqhabit')] } };
	changeStats(me, { op: 'card.save', where: { habit: walking }, card: makeCard(theirs) });
	changeStats(me, { op: 'headline', habit: walking, card: makeCard({ ...theirs, title: 'Zqheadline' }) });
	createKey(me, { name: 'Zqkey', scopes: ['log'], habitIds: [idIn(habit, 'Zqhabit')] });
	createKey(me, { name: 'Phone', scopes: ['log'], habitIds: null });
	await makePasscode(me, 'secret-1');
	token = 'sweep';
	db.insert(authSession).values({ id: sessionIdOf(token), accountId: me, expiresAt: new Date(Date.now() + 86_400_000) }).run();
});

/** Load one of the app's pages as the browser would, private habits hidden. */
async function load(file: string, path: string, params: Row = {}, more: Partial<App.Locals> = {}) {
	const mod = await LOADS[file]();
	const e = { locals: { ...locals(), ...more }, params, url: new URL(path, 'http://x'), cookies: { get: () => undefined, getAll: () => [], set() {}, delete() {} }, request: new Request('http://x/'), depends() {}, untrack: (f: () => unknown) => f(), parent: async () => ({}), setHeaders() {}, fetch, route: { id: file }, isDataRequest: false, getClientAddress: () => '' };
	try {
		return await mod.load?.(e);
	} catch (x) {
		const r = x as { status?: number; location?: string; body?: unknown };
		// A redirect or a refusal: its words are looked at too.
		if (typeof r.status === 'number') return { ...r };
		throw x;
	}
}

describe('no page holds a word of a hidden private habit', () => {
	/** What stands in a page's address: something anyone may see. */
	const PARAMS: Record<string, () => Row[]> = {
		'habits/[id]': () => ['Walking', 'Scrolling', 'Day'].map((n) => ({ id: idIn(habit, n) })),
		'library/[id]': () => [{ id: idIn(task, 'Walk') }, { id: 'new' }],
		'library/collections/[id]': () => [{ id: idIn(collection, 'Mixed') }, { id: 'new' }],
		'log/[id]': () => db.select({ id: occurrence.id, name: habit.name }).from(occurrence).innerJoin(habit, eq(occurrence.habitId, habit.id)).where(eq(habit.accountId, me)).all().filter((o) => !o.name.startsWith('Zq')).map(({ id }) => ({ id })),
		'day/[date]': () => [0, -1, -4].map((n) => ({ date: addDays(today, n) })),
		'gallery/[slug]': () => [{ slug: 'quit-smoking' }],
		'settings/theme/[id]': () => [{ id: 'paper' }],
		'q/[habit]': () => [{ habit: 'Walking' }]
	};
	const QUERIES: Record<string, string[]> = { history: ['', '?notes', '?q=zq', '?q=walk'], stats: ['', '?board=x'], habits: ['', '?archived'], library: ['', '?archived'], journal: [''] };

	it.each(Object.keys(LOADS))('%s', async (file) => {
		const route = file.replace('../../routes/', '').replace('(app)/', '').replace(/\/?\+(page|layout)\.server\.ts$/, '');
		const which = Object.keys(PARAMS).filter((k) => route === k || route.startsWith(`${k}/`)).sort((a, b) => b.length - a.length)[0];
		if (route.includes('[')) expect(which, `say what stands in the address of ${route}`).toBeDefined();
		const found: string[] = [];
		for (const params of which ? PARAMS[which]() : [{}])
			for (const q of QUERIES[route] ?? ['']) for (const w of words(await load(file, `/${route}${q}`, params))) if (!/: zq$/.test(w)) found.push(`${JSON.stringify(params)}${q} ${w}`);
		expect(found).toEqual([]);
	});
});

it('nor do the days to come that a device keeps, and none of a private habit is named to it', async () => {
	const { locked } = privacyOf(me, token, undefined);
	const pages = pagesToKeep(me, today, locked);
	const theirs = ['Zqhabit', 'Zqvice', 'Zqgroup', 'Zqinner'].map((n) => idIn(habit, n));
	expect(pagesToKeep(me, today).some((p) => theirs.some((id) => p.address.includes(id)))).toBe(true);
	expect(pages.filter((p) => theirs.some((id) => p.address.includes(id)))).toEqual([]);
	const ahead = pages.filter((p) => p.on);
	expect(ahead.length).toBeGreaterThan(3);
	const found: string[] = [];
	for (const { address, on } of ahead) {
		const id = /^\/log\/(.+)$/.exec(address)?.[1];
		for (const file of ['../../routes/(app)/+layout.server.ts', id ? '../../routes/(app)/log/[id]/+page.server.ts' : '../../routes/(app)/+page.server.ts']) {
			const data = await load(file, address, id ? { id } : {}, { ahead: { today, date: on! } });
			// Drawn, not refused: a log to come has its id already.
			expect((data as Row).status).toBeUndefined();
			found.push(...words(data).map((w) => `${address} on ${on} ${w}`));
		}
	}
	expect(found).toEqual([]);
});

describe('a key without private access is told no word of one', () => {
	const READS: [string, Row][] = [
		['describe', {}],
		['describe', { archived: true }],
		['today', {}],
		['logs', { days: 30 }],
		['values', { days: 30 }],
		['habit_summary', { days: 30 }],
		['events', {}],
		['search_notes', {}],
		['analysis_options', {}],
		['setup_read', { ref: 'habits' }],
		['setup_read', { ref: 'settings' }],
		['setup_read', { ref: 'stats' }],
		['setup_read', { ref: 'views' }],
		['setup_read', { ref: 'templates' }],
		['setup_read', { ref: 'habit:Walking' }],
		['setup_read', { ref: 'habit:Day' }],
		['setup_read', { ref: 'task:Walk' }],
		['setup_guide', {}]
	];
	it.each(READS)('%s %j', (name, input) => {
		const k = createKey(me, { name: 'AI', scopes: ['read', 'log', 'notes', 'edit'], habitIds: null });
		if ('error' in k) throw new Error(k.error);
		const actor = actorForKey(k.secret)!;
		revokeKey(me, k.id);
		// Saved templates belong to no habit, so such a key reads them (docs/integrations.md).
		expect(words(runAgreed(actor, name, input)).filter((w) => !/^(myTemplates|mine)\./.test(w))).toEqual([]);
	});

	it('nor by a refusal that lists what there is', () => {
		const k = createKey(me, { name: 'AI', scopes: ['read', 'log', 'edit'], habitIds: null });
		if ('error' in k) throw new Error(k.error);
		const actor = actorForKey(k.secret)!;
		revokeKey(me, k.id);
		// The Area's name is no Area either, as any made-up one is.
		for (const area of ['None', 'Zqarea']) {
			const ask = () => runAgreed(actor, 'bulk', { action: { name: 'archive_tasks' }, filter: { area } });
			expect(ask).toThrow(`No Area called “${area}”. Pick one of: `);
			expect(ask).not.toThrow(/Pick one of:.*Zqarea/);
			expect(ask).toThrow(/Pick one of:.*Health/);
		}
	});
});

describe('what a page changes meanwhile leaves their part as it was', () => {
	const ENDPOINTS = import.meta.glob('../../routes/api/*/+server.ts') as Record<string, () => Promise<Record<string, (e: unknown) => Promise<Response>>>>;
	const post = async (route: string, body: Row) => (await (await ENDPOINTS[`../../routes/api/${route}/+server.ts`]()).POST({ locals: locals(), params: {}, url: new URL('http://x/'), cookies: { get: () => undefined }, request: new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) })).json() as Promise<Row>;
	const stats = (body: Row) => post('stats', body);
	const page = async (route: string, params: Row = {}) => (await load(`../../routes/(app)/${route}/+page.server.ts`, `/${route}`, params)) as Row;
	/** One of a page's form actions, as its form sends it. */
	const act = async (route: string, name: string, params: Row, fields: Record<string, string> = {}) => {
		const { actions } = (await LOADS[`../../routes/(app)/${route}/+page.server.ts`]()) as unknown as { actions: Record<string, (e: unknown) => Promise<unknown>> };
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		return actions[name]({ locals: locals(), params, url: new URL('http://x/'), cookies: { get: () => undefined }, request: new Request('http://x/', { method: 'POST', body }) });
	};
	const boards = () => getStats(me).boards;
	const boardId = (name: string) => boards().find((b) => b.name === name)!.id;
	const shownBoards = async () => ((await page('stats')).boards as { id: string; name: string }[]).filter((b) => ['All of it', 'One', 'Two'].includes(b.name));
	const cards = () => boards().find((b) => b.name === 'All of it')!.cards.map((c) => c.title);
	const refused = (body: Row) => expect(stats(body), JSON.stringify(body)).rejects.toMatchObject({ status: 403 });

	it('the boards', async () => {
		for (const name of ['One', 'Two']) await stats({ op: 'board.add', name });
		const at = boards().map((b) => b.name);
		const mine = await shownBoards();
		expect(mine.map((b) => b.name)).toEqual(['All of it', 'One', 'Two']);
		// Two of those shown change places, and back; the hidden ones stand where they stood.
		const all = ((await page('stats')).boards as { id: string }[]).map((b) => b.id);
		await stats({ op: 'board.move', id: mine[2].id, dir: -1 });
		expect((await shownBoards()).map((b) => b.name)).toEqual(['All of it', 'Two', 'One']);
		await stats({ op: 'board.order', ids: all });
		expect(boards().map((b) => b.name)).toEqual(at);
		// One deleted goes back in its place, by its place among those shown.
		const r = await stats({ op: 'board.delete', id: boardId('One') });
		await stats({ op: 'board.restore', board: (r.gone as Row).board, index: all.indexOf(mine[1].id), open: false });
		expect(boards().map((b) => b.name)).toEqual(at);
		// Stats opens with a hidden one: the page isn't told, and what it opens with stays.
		changeStats(me, { op: 'open', value: boardId('Zqboardhabit') });
		expect(await page('stats')).toMatchObject({ open: 'last' });
		expect(getStats(me).open).toBe(boardId('Zqboardhabit'));
		for (const op of ['board.delete', 'last'] as const) await refused({ op, id: boardId('Zqboardcards') });
		await refused({ op: 'board.patch', id: boardId('Zqboardtag'), name: 'Mine now' });
		await refused({ op: 'open', value: boardId('Zqboardarea') });
		await refused({ op: 'card.save', where: { board: boardId('Zqboardidentity') }, card: makeCard({ title: 'New' }) });
	});

	it('the cards', async () => {
		const id = boardId('All of it');
		const had = cards();
		const where = { board: id };
		await stats({ op: 'card.save', where, card: makeCard({ title: 'Second' }), index: 1 });
		expect(cards()).toEqual([...had, 'Second']);
		const shown = ((await load('../../routes/(app)/stats/+page.server.ts', `/stats?board=${id}`)) as { board: { cards: { id: string; title: string }[] } }).board.cards;
		expect(shown.map((c) => c.title)).toEqual(['Kept', 'Second']);
		await stats({ op: 'card.order', where, ids: [shown[1].id, shown[0].id] });
		expect(cards().filter((t) => t.startsWith('Zq'))).toEqual(had.slice(1));
		expect(cards().indexOf('Second')).toBeLessThan(cards().indexOf('Kept'));
		await refused({ op: 'board.delete', id });
		// With the last one shown gone, the board would be kept back too, and its Undo refused.
		await stats({ op: 'card.delete', where, id: shown[1].id });
		await refused({ op: 'card.delete', where, id: shown[0].id });
		expect(cards()).toEqual(had);
		const walking = idIn(habit, 'Walking');
		await refused({ op: 'habit.reset', habit: walking });
		await refused({ op: 'headline', habit: walking, card: null });
	});

	it('the tags and the Collection a view is kept to', async () => {
		const views = (await page('library')).views as { defaults: Record<string, Row>; saved: unknown[] };
		const theirs = () => getViews(me).defaults.library;
		expect(views.defaults.library).toMatchObject({ tags: [], withheld: expect.stringMatching(/^t[\w-]+$/) });
		await post('views', { op: 'update', page: 'library', view: 'default', state: { ...views.defaults.library, sort: 'name' } });
		expect(theirs()).toMatchObject({ tags: ['Zqtag'], sort: 'name' });
		changeViews(me, { op: 'update', page: 'library', view: 'default', state: { ...emptyState(), collection: idIn(collection, 'Zqcollection') } });
		const { withheld, ...state } = ((await page('library')).views as typeof views).defaults.library;
		expect(state.collection).toBeNull();
		// Another one picked, and the Undo of it.
		await post('views', { op: 'update', page: 'library', view: 'default', state: { ...state, withheld, collection: idIn(collection, 'Mixed') } });
		expect(theirs().collection).toBe(idIn(collection, 'Mixed'));
		await post('views', { op: 'update', page: 'library', view: 'default', state: { ...state, withheld } });
		expect(theirs().collection).toBe(idIn(collection, 'Zqcollection'));
		changeViews(me, { op: 'update', page: 'library', view: 'default', state: { ...emptyState(), tags: ['Zqtag'] } });
	});

	it('a tag’s place in Settings: its grouping can’t be deleted as an empty one', async () => {
		const data = (await page('settings')) as { tags: Row[]; tagsUnseen: Row[] };
		expect(data.tagsUnseen).toEqual([{ grouping: null, levels: [1] }]);
	});

	it('a key changing such a view, too', () => {
		const k = createKey(me, { name: 'AI', scopes: ['read', 'edit'], habitIds: null });
		if ('error' in k) throw new Error(k.error);
		runAgreed(actorForKey(k.secret)!, 'setup', { apply: true, changes: [{ op: 'view', change: { op: 'update', page: 'library', view: 'default', state: { sort: 'name' } } }] });
		revokeKey(me, k.id);
		expect(getViews(me).defaults.library).toMatchObject({ tags: ['Zqtag'], sort: 'name' });
	});

	it('a Collection of theirs has a page only behind the passcode', async () => {
		const file = '../../routes/(app)/library/collections/[id]/+page.server.ts';
		for (const name of ['Zqcollection', 'Zqsmart', 'Zqsmartarea']) expect(await load(file, '/library/collections/x', { id: idIn(collection, name) }), name).toMatchObject({ status: 303, location: '/private?to=%2Flibrary%2Fcollections%2Fx' });
	});

	it('a Collection with one of theirs in it is not emptied of the rest, nor deleted', async () => {
		const id = idIn(collection, 'Mixed');
		const [walk, pill] = [idIn(task, 'Walk'), idIn(task, 'Zqtask')];
		const held = () => db.select({ id: collectionTask.taskId }).from(collectionTask).where(eq(collectionTask.collectionId, id)).all().map((r) => r.id).sort();
		const was = held();
		expect(was).toEqual([walk, pill].sort());
		const emptied = await act('library/collections/[id]', 'patch', { id }, { payload: JSON.stringify({ set: { taskIds: [] }, was: { taskIds: [walk] } }) });
		expect(emptied).toMatchObject({ status: 400, data: { error: expect.stringContaining('Show your private habits first') } });
		expect(await act('library/collections/[id]', 'delete', { id })).toMatchObject({ status: 400 });
		const rules = { smart: true, filter: { tags: [], areaId: null, text: 'walk' } };
		expect(await act('library/collections/[id]', 'patch', { id }, { payload: JSON.stringify({ set: rules }) })).toMatchObject({ status: 400 });
		expect(held()).toEqual(was);
		// Nor made one that would be kept back at once.
		const smart = { name: 'Mine', parentId: null, smart: true, filter: { tags: [], areaId: null, text: 'zqta' }, taskIds: [] };
		expect(await act('library/collections/[id]', 'save', { id: 'new' }, { payload: JSON.stringify(smart) })).toMatchObject({ status: 400 });
		expect(db.select().from(collection).where(eq(collection.name, 'Mine')).all()).toEqual([]);
	});

	it('the questions a habit was shared with', async () => {
		const id = idIn(habit, 'Day');
		const field = (name: string) => shareContext(me, id)!.metrics.find((m) => m.name === name)!.id;
		const number = (label: string, ...metrics: string[]) => ({ label, unit: '', metrics, default: 1, scale: false, leave: [] });
		const [theirs, mine] = [field('Zqfield'), field('Km')];
		keepShared(me, id, { ...shareForm.parse({ name: 'Day' }), numbers: [number('How far?', mine), number('Zqhow much?', theirs)] });
		const start = ((await page('habits/[id]/share', { id })) as { start: ShareForm }).start;
		expect(start.numbers.map((n) => n.label)).toEqual(['How far?']);
		const sent = act('habits/[id]/share', 'save', { id }, { share: JSON.stringify({ ...start, description: 'New', numbers: [{ ...start.numbers[0], label: 'Km?' }] }) });
		await expect(sent).rejects.toMatchObject({ status: 303 });
		const next = shareStartFor(me, id, shareContext(me, id)!);
		expect(next.description).toBe('New');
		expect(next.numbers.map((n) => [n.label, n.metrics])).toEqual([['Km?', [mine]], ['Zqhow much?', [theirs]]]);
	});

	it('one inside such a Collection stands at the top of the Library, and stays inside it', async () => {
		run('setup', { apply: true, changes: [{ op: 'collection', set: { name: 'Inside', tasks: ['Walk'], parent: 'Zqsmart' } }] });
		const list = (await page('library')).collections as { name: string; parentId: string | null }[];
		expect(list.map((c) => [c.name, c.parentId])).toEqual([['Inside', null], ['Mixed', null]]);
		await act('library/collections/[id]', 'patch', { id: idIn(collection, 'Inside') }, { payload: JSON.stringify({ set: { name: 'Within' } }) });
		expect(db.select().from(collection).where(eq(collection.name, 'Within')).get()!.parentId).toBe(idIn(collection, 'Zqsmart'));
		run('setup', { apply: true, changes: [{ op: 'collection', collection: 'Within', delete: true }] });
	});
});

describe('what stays', () => {
	it('last time on a log is that of the logs anyone may see', async () => {
		const id = db.select({ id: occurrence.id }).from(occurrence).where(and(eq(occurrence.habitId, idIn(habit, 'Walking')), eq(occurrence.date, today))).get()!.id;
		const log = (await load('../../routes/(app)/log/[id]/+page.server.ts', `/log/${id}`, { id })) as { recap: Record<string, { text: string }>; items: { previous: unknown[] }[] };
		expect(log.recap[idIn(task, 'Walk')].text).toContain('5');
		expect(log.items[0].previous).toHaveLength(1);
	});

	it('when and how often a Task was logged, by the logs anyone may see', async () => {
		const { tasks } = (await load('../../routes/(app)/library/+page.server.ts', '/library')) as { tasks: { name: string; timesLogged: number; usedIn: string[] }[] };
		expect(tasks.find((t) => t.name === 'Walk')).toMatchObject({ timesLogged: 1, usedIn: ['Walking'] });
		const one = (await load('../../routes/(app)/library/[id]/+page.server.ts', '/library/x', { id: idIn(task, 'Walk') })) as { usage: { timesLogged: number } };
		expect(one.usage.timesLogged).toBe(1);
	});

	it('one press takes a shared Task’s last time from the logs anyone may see', () => {
		// The private log is the later one, so without a word about it that is the last time.
		const day = addDays(today, -1);
		run('setup', { apply: true, changes: [{ op: 'add_habit', key: 's', habit: { name: 'Strolling', direction: 'build', startDate: today, schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] }, variants: [{ name: 'Default', slots: [{ taskId: 'Walk' }] }] } }] });
		run('log_value', { habit: 'Walking', date: addDays(today, -2), field: 'Km', value: 4 });
		run('log_undo', { habit: 'Walking', date: day, clear: true });
		const h = idIn(habit, 'Strolling');
		const occ = ensureToday(me, h, db.select({ s: habit.schedule }).from(habit).where(eq(habit.id, h)).get()!.s as ScheduleForm, today)!;
		const logged = () => db.select({ v: entry.values }).from(entry).where(eq(entry.occurrenceId, occ.id)).all().flatMap((e) => Object.values(e.v)).filter((v) => typeof v === 'number');
		expect(doneOcc(tapActor(locals()), occ, 'same', null)).toBe('done');
		expect(logged()).toEqual([4]);
		run('setup', { apply: true, changes: [{ op: 'delete', habit: 'Strolling' }] });
	});

	it('a unit on the list that only one of their fields is in: it still counts as used, so it is turned off and not deleted', async () => {
		const { usedUnits } = (await load('../../routes/(app)/settings/+page.server.ts', '/settings')) as { usedUnits: Record<string, number> };
		expect(usedUnits).toEqual({ min: 1 });
	});

	it('a tag another habit’s rule picks by, or that no Task has', async () => {
		const names = async () => ((await load('../../routes/(app)/library/+page.server.ts', '/library')) as { tags: string[] }).tags;
		run('setup', { apply: true, changes: [{ op: 'tag', tag: 'Spare', grouping: getGroupings(me)[0].name }] });
		expect(await names()).toEqual(['Spare']);
		run('setup', { apply: true, changes: [{ op: 'add_habit', habit: { name: 'Mixed bag', direction: 'build', startDate: today, schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] }, variants: [{ name: 'Default', slots: [{ taskId: null, fillRule: { must: { Zqtag: 1 } } }] }] } }] });
		expect(await names()).toEqual(['Spare', 'Zqtag']);
	});

	it('a key for one of them can be revoked, by no name of its own', async () => {
		const { keys } = (await load('../../routes/(app)/settings/+page.server.ts', '/settings')) as { keys: { name: string; habitIds: string[] | null }[] };
		expect(keys.map((k) => [k.name, k.habitIds])).toEqual(expect.arrayContaining([['A key for private habits', []], ['Phone', null]]));
	});
});
