// What the Library's pages do on the server: a Collection saved line by line, deleted and put back; a Task type saved
// whole and taken back; and what the Task page makes on the spot (a Collection, a tag in its grouping, a Task inside).
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { getTaskForm, listTasks, saveTask } from '#lib/server/repo/tasks.ts';
import { listCollections, saveCollection } from '#lib/server/repo/collections.ts';
import { listTags } from '#lib/server/repo/tags.ts';
import { getTaskTypes, saveSettings } from '#lib/server/settings.ts';
import { ownTypes } from '#lib/server/settings-patch.ts';
import { starterGroupings } from '#lib/groupings.ts';
import { taskForm } from '#lib/forms.ts';
import { typeFromTask } from '#lib/task-types.ts';
import { PACKS } from '#lib/packs.ts';
import { actions as collectionActions } from './collections/[id]/+page.server';
import { actions as taskActions } from './[id]/+page.server';
import { actions as listActions } from './+page.server';

let me: string;
type Out = { status?: number; data?: Record<string, unknown> } & Record<string, unknown>;
/** Run a page's action as a form post would, with these fields. */
async function run(action: unknown, id: string, fields: Record<string, string>): Promise<Out> {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const request = new Request('http://localhost/x', { method: 'POST', body });
	return (action as (e: unknown) => Promise<Out>)({ request, locals: { account: { id: me } }, params: { id }, url: new URL('http://localhost/x'), cookies: { get: () => undefined } });
}
const failed = (r: Out) => (r && typeof r.status === 'number' && r.data ? (r.data as { error?: string; typeError?: string }) : null);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('library-actions', 'correct horse battery');
});

describe('a Collection, line by line', () => {
	it('saves one line, checks only what it sends, and refuses a smart one with no rule', async () => {
		const id = saveCollection(me, null, { name: 'x'.repeat(70), parentId: null, filter: null, taskIds: [] })!;
		// A name from before the limit stays: a change to another line still saves.
		const t = saveTask(me, null, taskForm.parse({ name: 'Walk', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;
		const ok = await run(collectionActions.patch, id, { payload: JSON.stringify({ set: { taskIds: [t] } }) });
		expect(ok).toMatchObject({ collection: { taskIds: [t], name: 'x'.repeat(70) } });
		const smart = await run(collectionActions.patch, id, { payload: JSON.stringify({ set: { smart: true } }) });
		expect(failed(smart)?.error).toMatch(/rule/);
		const long = await run(collectionActions.patch, id, { payload: JSON.stringify({ set: { name: 'y'.repeat(61) } }) });
		expect(failed(long)?.error).toMatch(/60 characters/);
		const ruled = await run(collectionActions.patch, id, { payload: JSON.stringify({ set: { smart: true, filter: { tags: ['Not yet on a Task'], areaId: null, text: '' } } }) });
		expect(ruled).toMatchObject({ collection: { smart: true, filter: { tags: ['Not yet on a Task'] } } });
	});

	it('keeps a Task picked or taken out elsewhere since its page loaded', async () => {
		const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((x) => saveTask(me, null, taskForm.parse({ name: `Pick ${x}`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!);
		const id = saveCollection(me, null, { name: 'Picks', parentId: null, filter: null, taskIds: [a, b] })!;
		const picks = (taskIds: string[], smart = false) => ({ smart, filter: { tags: [], areaId: null, text: smart ? 'x' : '' }, taskIds });
		const patch = (set: object, was: object) => run(collectionActions.patch, id, { payload: JSON.stringify({ set, was }) });
		const now = () => new Set(listCollections(me).find((x) => x.id === id)!.taskIds);
		// On the phone C goes in and A out; the page here still has A and B, puts D in and takes B out.
		await patch(picks([b, c]), picks([a, b]));
		await patch(picks([a, d]), picks([a, b]));
		expect(now()).toEqual(new Set([c, d]));
		// Its Undo takes back only what it did.
		await patch(picks([a, b]), picks([a, d]));
		expect(now()).toEqual(new Set([c, b]));
		// Back from Smart, which keeps no picks here, the whole list the page kept goes.
		await patch(picks([b, c], true), picks([b, c]));
		await patch(picks([b, c]), picks([b, c], true));
		expect(now()).toEqual(new Set([b, c]));
		// Made Smart elsewhere meanwhile: this page's picks go whole too.
		await patch(picks([b, c], true), picks([b, c]));
		await patch(picks([b, c, d]), picks([b, c]));
		expect(now()).toEqual(new Set([b, c, d]));
		// Smart on this page, hand-picked elsewhere since: what it picks comes on top.
		await patch(picks([a], false), picks([a, b, c], false));
		await patch(picks([b, c]), picks([b, c], true));
		expect(now()).toEqual(new Set([d, b, c]));
	});

	it('is deleted at once and put back as it was, with the Collections inside it', async () => {
		const top = saveCollection(me, null, { name: 'Top', parentId: null, filter: null, taskIds: [] })!;
		const kid = saveCollection(me, null, { name: 'Kid', parentId: top, filter: null, taskIds: [] })!;
		const r = await run(collectionActions.delete, top, {});
		expect(r).toMatchObject({ children: [kid] });
		expect(listCollections(me).some((c) => c.id === top)).toBe(false);
		await run(collectionActions.restore, top, { payload: JSON.stringify(r) });
		expect(listCollections(me).find((c) => c.id === kid)?.parentId).toBe(top);
	});

	it('puts nothing into a Collection of another account named in a put back', async () => {
		const other = await createAccount('library-actions-other', 'correct horse battery');
		const theirs = saveCollection(other, null, { name: 'Theirs', parentId: null, filter: null, taskIds: [] })!;
		const t = saveTask(me, null, taskForm.parse({ name: 'Mine to keep', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;
		const loose = saveCollection(me, null, { name: 'Loose', parentId: null, filter: null, taskIds: [] })!;
		const forged = { deleted: { id: theirs, name: 'Theirs', parentId: null, filter: null, taskIds: [t] }, children: [loose] };
		await run(collectionActions.restore, theirs, { payload: JSON.stringify(forged) });
		expect(listCollections(other).find((c) => c.id === theirs)?.taskIds).toEqual([]);
		expect(listCollections(me).find((c) => c.id === loose)?.parentId).toBeNull();
		expect(listCollections(me).some((c) => c.id === theirs)).toBe(false);
	});

	it('puts one back at the top when the parent it names is not a top-level Collection of this account', async () => {
		const other = await createAccount('library-actions-parent', 'correct horse battery');
		const theirs = saveCollection(other, null, { name: 'Theirs', parentId: null, filter: null, taskIds: [] })!;
		const top = saveCollection(me, null, { name: 'Top two', parentId: null, filter: null, taskIds: [] })!;
		const kid = saveCollection(me, null, { name: 'Kid two', parentId: top, filter: null, taskIds: [] })!;
		const back = async (parentId: string) => {
			const id = crypto.randomUUID();
			await run(collectionActions.restore, id, { payload: JSON.stringify({ deleted: { id, name: `Back ${parentId.slice(0, 4)}`, parentId, filter: null, taskIds: [] }, children: [] }) });
			return listCollections(me).find((c) => c.id === id);
		};
		expect((await back(theirs))?.parentId).toBeNull();
		expect((await back(kid))?.parentId).toBeNull();
		expect((await back(crypto.randomUUID()))?.parentId).toBeNull();
		expect((await back(top))?.parentId).toBe(top);
	});

	it('keeps nesting one level deep when it is put back', async () => {
		const outer = saveCollection(me, null, { name: 'Outer', parentId: null, filter: null, taskIds: [] })!;
		const gone = saveCollection(me, null, { name: 'Gone', parentId: null, filter: null, taskIds: [] })!;
		const was = saveCollection(me, null, { name: 'Was inside', parentId: gone, filter: null, taskIds: [] })!;
		const r = await run(collectionActions.delete, gone, {});
		// What was inside has one of its own by now: it stays at the top.
		saveCollection(me, null, { name: 'Inside that', parentId: was, filter: null, taskIds: [] });
		await run(collectionActions.restore, gone, { payload: JSON.stringify(r) });
		expect(listCollections(me).find((c) => c.id === was)?.parentId).toBeNull();
		// One that names a parent and others to take in goes back at the top, with them inside.
		const solo = saveCollection(me, null, { name: 'Solo', parentId: null, filter: null, taskIds: [] })!;
		const id = crypto.randomUUID();
		await run(collectionActions.restore, id, { payload: JSON.stringify({ deleted: { id, name: 'Both', parentId: outer, filter: null, taskIds: [] }, children: [solo] }) });
		expect(listCollections(me).find((c) => c.id === id)?.parentId).toBeNull();
		expect(listCollections(me).find((c) => c.id === solo)?.parentId).toBe(id);
	});

	it('keeps what was typed when a new one is refused', async () => {
		const sent = { name: 'Morning', parentId: null, smart: true, filter: { tags: [], areaId: null, text: '' }, taskIds: [] };
		const r = await run(collectionActions.save, 'new', { payload: JSON.stringify(sent) });
		expect(failed(r)).toMatchObject({ error: expect.stringMatching(/rule/), payload: sent });
	});
});

describe('a Task type of one’s own', () => {
	const form = () => ({
		restTimerEnabled: false,
		rowOne: 'set',
		rowMany: 'sets',
		betweenName: '',
		metrics: [{ ...taskForm.shape.metrics.element.parse({ id: crypto.randomUUID(), name: 'Feel', type: 'choice', repeats: false, choices: [{ id: '5a8d3f1e-0000-4000-8000-000000000001', name: 'Easy' }, { id: '5a8d3f1e-0000-4000-8000-000000000002', name: 'Hard' }], scores: { '5a8d3f1e-0000-4000-8000-000000000001': 1, '5a8d3f1e-0000-4000-8000-000000000002': 3 } }) }]
	});

	it('keeps its options and numbers, and two names in other scripts don’t replace each other', async () => {
		for (const name of ['Плавание', 'Бег']) await run(taskActions.saveType, 'new', { type: JSON.stringify({ replace: null, type: typeFromTask(name, form()) }) });
		const own = ownTypes(me);
		expect(own.map((t) => t.name)).toEqual(['Плавание', 'Бег']);
		expect(own[0].metrics[0].choices).toEqual([{ name: 'Easy', score: 1 }, { name: 'Hard', score: 3 }]);
		expect(own[0].words?.betweenName).toBe('Pause');
	});

	it('replaces the one picked, and Undo puts it back', async () => {
		const target = ownTypes(me)[0];
		const r = await run(taskActions.saveType, 'new', { type: JSON.stringify({ replace: target.key, type: typeFromTask('Swim', { ...form(), metrics: [] }) }) });
		expect(r).toMatchObject({ typeSaved: 'Swim', key: target.key, was: { name: 'Плавание' } });
		expect(ownTypes(me).find((t) => t.key === target.key)?.name).toBe('Swim');
		await run(taskActions.undoType, 'new', { payload: JSON.stringify({ key: r.key, was: r.was }) });
		expect(ownTypes(me).find((t) => t.key === target.key)?.name).toBe('Плавание');
	});

	it('never makes a second type of a name a pack’s or a plain type has, and saves over one’s own of that name', async () => {
		saveSettings(me, { packs: ['gym'], taskTypes: [...ownTypes(me), ...PACKS.find((p) => p.id === 'gym')!.types] });
		const before = ownTypes(me).length;
		const pack = await run(taskActions.saveType, 'new', { type: JSON.stringify({ replace: null, type: typeFromTask('strength', form()) }) });
		expect(failed(pack)?.typeError).toMatch(/^Not saved: Strength comes with the Gym pack/);
		const plain = await run(taskActions.saveType, 'new', { type: JSON.stringify({ replace: null, type: typeFromTask('COUNT', form()) }) });
		expect(failed(plain)?.typeError).toMatch(/Count is always there/);
		expect(ownTypes(me)).toHaveLength(before);
		// One's own, typed in another case, is saved over, with what it was for Undo.
		const mine = await run(taskActions.saveType, 'new', { type: JSON.stringify({ replace: null, type: typeFromTask('бег', form()) }) });
		expect(mine).toMatchObject({ typeSaved: 'бег', was: { name: 'Бег' } });
		expect(ownTypes(me)).toHaveLength(before);
	});

	it('says what to do when a field has no name', async () => {
		const r = await run(taskActions.saveType, 'new', { type: JSON.stringify({ replace: null, type: { ...typeFromTask('X', form()), metrics: [{ name: '', type: 'number', unit: '', repeats: false, step: null }] } }) });
		expect(failed(r)?.typeError).toMatch(/name every field/);
		expect(getTaskTypes(me).some((t) => t.name === 'X')).toBe(false);
	});
});

describe('made on the spot from a Task’s page', () => {
	it('a hand-picked Collection by its name', async () => {
		const r = await run(taskActions.newCollection, 'new', { name: ' Quick ones ' });
		expect(listCollections(me).find((c) => c.id === r.id)).toMatchObject({ name: 'Quick ones', filter: null });
		expect(failed(await run(taskActions.newCollection, 'new', { name: ' ' }))?.error).toMatch(/Name/);
	});

	it('a tag in the grouping picked, or the one there in any case', async () => {
		saveSettings(me, { groupings: [...starterGroupings(), { id: 'skills', name: 'Skills', one: 'skill', levels: [{ id: 1, name: 'some', weight: 1 }] }] });
		expect(await run(taskActions.tagIn, 'new', { name: 'Listening', grouping: 'skills' })).toMatchObject({ name: 'Listening' });
		expect(listTags(me).find((t) => t.name === 'Listening')?.grouping).toBe('skills');
		expect(await run(taskActions.tagIn, 'new', { name: 'LISTENING', grouping: 'main' })).toMatchObject({ name: 'Listening' });
		expect(listTags(me).filter((t) => t.name.toLowerCase() === 'listening')).toHaveLength(1);
	});

	it('a Library Task by its name, and another Task’s fields whole', async () => {
		const r = await run(taskActions.quickTask, 'new', { name: 'Warm up' });
		expect(listTasks(me).find((t) => t.id === r.id)?.name).toBe('Warm up');
		const w = crypto.randomUUID();
		const src = saveTask(me, null, taskForm.parse({ name: 'Src', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: w, name: 'Pages', type: 'count', repeats: false, prompts: [] }], parts: [] }))!;
		const f = await run(taskActions.fieldsOf, 'new', { id: src });
		expect(f).toMatchObject({ name: 'Src', metrics: [{ id: w, name: 'Pages', type: 'count' }] });
		// With the clock between its rows and what a row is called, so a new Task can be made like it.
		const laps = saveTask(me, null, taskForm.parse({ name: 'Swim', restTimerEnabled: true, restTimerSeconds: 60, rowOne: 'length', rowMany: 'lengths', betweenName: 'Breather', tags: [], metrics: [{ id: crypto.randomUUID(), name: 'Time', type: 'duration', repeats: true, prompts: [] }], parts: [] }))!;
		expect(await run(taskActions.fieldsOf, 'new', { id: laps })).toMatchObject({ restTimerEnabled: true, rowOne: 'length', rowMany: 'lengths', betweenName: 'Breather' });
	});
});

describe('a Task’s ⋯ on the Library', () => {
	it('duplicates with a copy’s name, and deletes so Undo can put it back', async () => {
		const id = saveTask(me, null, taskForm.parse({ name: 'Plank', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;
		const copy = await run(listActions.duplicate, '', { id });
		expect(copy).toMatchObject({ name: 'Plank (copy)' });
		expect(await run(listActions.delete, '', { id: copy.id as string })).toMatchObject({ deleted: { archived: false } });
		expect(listTasks(me).some((t) => t.id === copy.id)).toBe(false);
		expect(getTaskForm(me, copy.id as string)).not.toBeNull();
	});

	it('archives on the Task’s page without leaving it', async () => {
		const id = saveTask(me, null, taskForm.parse({ name: 'Squat', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;
		expect(await run(taskActions.archive, id, {})).toEqual({ archived: true });
		expect(listTasks(me).some((t) => t.id === id)).toBe(false);
	});
});
