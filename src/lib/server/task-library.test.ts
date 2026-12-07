// The Library's own rules: a tag typed in another case joins the one there, and a Collection counts only Tasks shown.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { tag } from './db/schema';
import { createAccount } from './auth';
import { findTag, getTaskForm, listTagNames, listTasks, saveTask, setTaskArchived } from './repo/tasks';
import { collectionTasks, listCollections, saveCollection } from './repo/collections';
import { taskForm } from '#lib/forms.ts';

let me: string;
const task = (name: string, tags: { name: string; level: number }[] = []) =>
	saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags, metrics: [], parts: [] }))!;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('task-library', 'correct horse battery');
});

it('links a tag typed in another case to the one there, instead of making a second', () => {
	const a = task('Walk', [{ name: 'Outdoors', level: 2 }]);
	const b = task('Run', [{ name: 'outdoors', level: 3 }]);
	expect(db.select().from(tag).where(eq(tag.accountId, me)).all().map((t) => t.name)).toEqual(['Outdoors']);
	expect(getTaskForm(me, b)!.tags).toEqual([{ name: 'Outdoors', level: 3 }]);
	expect(getTaskForm(me, a)!.tags).toEqual([{ name: 'Outdoors', level: 2 }]);
});

it('prefers the exact spelling where old data has both, and lists the name once', () => {
	db.insert(tag).values({ id: crypto.randomUUID(), accountId: me, name: 'outdoors' }).run();
	const tags = db.select().from(tag).where(eq(tag.accountId, me)).all();
	expect(findTag(tags, 'outdoors')?.name).toBe('outdoors');
	expect(findTag(tags, 'OUTDOORS')?.name).toMatch(/^outdoors$/i);
	expect(findTag(tags, 'Focus')).toBeNull();
	expect(listTagNames(me).filter((n) => n.toLowerCase() === 'outdoors')).toHaveLength(1);
});

it('counts in a Collection only the Tasks listed, so an archived one isn’t counted', () => {
	const x = task('Stretch');
	const y = task('Plank');
	const id = saveCollection(me, null, { name: 'Floor', parentId: null, filter: null, taskIds: [x, y] })!;
	setTaskArchived(me, y, true);
	const all = listCollections(me);
	const c = all.find((k) => k.id === id)!;
	// The hand-picked ids still hold the archived one: it stays in the Collection.
	expect(c.taskIds).toHaveLength(2);
	expect([...collectionTasks(c, all, listTasks(me))]).toEqual([x]);
	expect([...collectionTasks(c, all, listTasks(me, { archived: true }))].sort()).toEqual([x, y].sort());
});
