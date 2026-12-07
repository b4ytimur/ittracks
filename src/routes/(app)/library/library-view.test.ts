// The Library's list is its view: the archived show while the view says so (the old ?archived link turns that on), and
// a view an assistant made with an identity's id reads by the identity's sentence on Habits.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveTask, setTaskArchived } from '#lib/server/repo/tasks.ts';
import { addArea } from '#lib/server/repo/areas.ts';
import { addIdentity } from '#lib/server/repo/identities.ts';
import { changeViews } from '#lib/server/views.ts';
import { taskForm } from '#lib/forms.ts';
import { fromTemplate, viewSettings, viewState } from '#lib/views.ts';
import { load as libraryLoad } from './+page.server';
import { load as habitsLoad } from '../habits/+page.server';
import Page from './+page.svelte';

// The page reads ?collection from its address; drawn here outside the app, it has a plain one.
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/library'), data: {} } }));

let me: string;
type Loaded = Record<string, unknown> & { initial: { archived: boolean; identity: string | null }; tasks: { name: string; archived: boolean }[] };
const run = (load: unknown, url = 'http://localhost/x') =>
	(load as (e: unknown) => Loaded)({ locals: { account: { id: me } }, url: new URL(url), cookies: { get: () => undefined } });
const task = (name: string, areaId: string | null = null) =>
	saveTask(me, null, taskForm.parse({ name, areaId, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('library-view', 'correct horse battery');
});

describe('the Library reads its view', () => {
	it('lists the archived Tasks too, and ?archived turns the archived on', () => {
		task('Lunges');
		setTaskArchived(me, task('Old drill'), true);
		const plain = run(libraryLoad);
		expect(plain.initial.archived).toBe(false);
		expect(plain.tasks.map((t) => [t.name, t.archived])).toEqual(expect.arrayContaining([['Lunges', false], ['Old drill', true]]));
		expect(run(libraryLoad, 'http://localhost/library?archived').initial.archived).toBe(true);
	});
});

describe('an identity in a view, by id or by sentence', () => {
	it('reads as its sentence on Habits, so the list filters and says it', () => {
		const id = addIdentity(me, 'I am someone who stretches');
		changeViews(me, { op: 'update', page: 'habits', view: 'default', state: viewState.parse({ identity: id }) });
		const r = run(habitsLoad) as Loaded & { views: { defaults: Record<string, { identity: string | null }> } };
		expect(r.initial.identity).toBe('I am someone who stretches');
		expect(r.views.defaults.habits.identity).toBe('I am someone who stretches');
	});
});

describe('the Library page', () => {
	const areas = [{ id: 'a1', name: 'Fitness', icon: '', color: '' }];
	const row = (id: string, name: string, more: Record<string, unknown> = {}) => ({
		id,
		name,
		areaId: null,
		archived: false,
		createdAt: 0,
		deleteAfter: null,
		tags: [],
		usedIn: [],
		lastLogged: null,
		timesLogged: 0,
		...more
	});
	const html = (tasks: ReturnType<typeof row>[], state: Record<string, unknown> = {}) => {
		const views = viewSettings.parse({ defaults: { library: viewState.parse(state) } });
		return (render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(Page, {
			props: { data: { tasks, tags: [], areas, collections: [], views, initial: viewState.parse(state), today: '2026-12-06', numberFields: [], inside: [] } }
		}).body.replace(/<!--.*?-->/g, '');
	};

	it('says what the filter is when nothing shows, with Clear filters', () => {
		const b = html([row('t1', 'Plank')], { areas: ['a1'] });
		expect(b).toContain('No Task shows for “every Task in Fitness”.');
		expect(b).toContain('Clear filters');
	});
	it('keeps the Tasks without an Area when the view says so', () => {
		const b = html([row('t1', 'Plank'), row('t2', 'Squat', { areaId: 'a1' })], { areas: [''] });
		expect(b).toContain('>Plank</a>');
		expect(b).not.toContain('>Squat</a>');
	});
	it('with every Task archived, offers to show the archived', () => {
		const b = html([row('t1', 'Plank', { archived: true })]);
		expect(b).toContain('Every Task is archived.');
		expect(b).toContain('Show the archived');
		expect(html([row('t1', 'Plank', { archived: true })], { archived: true })).toContain('>Plank</a>');
	});
	it('offers the starting sentences and a way to change the Areas', () => {
		const b = html([row('t1', 'Plank')]);
		expect(b).toContain('Start from a template');
		expect(b).toContain('href="/settings?g=track#areas"');
		expect(fromTemplate('gym').defaults.library.sort).toBe('used');
	});
});
