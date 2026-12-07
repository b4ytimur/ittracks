// Starting from templates in the app: what Add on a row turns on, what a broken one says, and your own templates'
// Remove with its Undo; and what can be changed on its page before adding it.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { savedTemplate, task } from './db/schema';
import { createAccount } from './auth';
import { addedAnswer, addTemplate, readAddForm, type AddResult } from './repo/templates';
import { listAreas } from './repo/areas';
import { getSavedTemplate, listSavedTemplates, putBackSavedTemplate, removeSavedTemplate, saveTemplate } from './repo/saved-templates';
import { getHabitForm } from './repo/habits';
import { getUnits } from './settings';
import { shareContext, sharedFile } from './share';
import { startHabit } from './start';
import { listGallery } from '#lib/gallery/index.ts';
import { readHabit } from '#lib/say/read.ts';
import { checkTemplate, SUGGESTED_AREA, templateFile, TEMPLATE_FORMAT, TEMPLATE_VERSION, type TemplateFile } from '#lib/template.ts';
import { shareStart } from '../../routes/(app)/habits/[id]/share/start';

let me: string;
const today = '2026-11-25';
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('templates-start', 'correct horse battery');
});
const gallery = (slug: string) => listGallery(getUnits(me)).find((g) => g.slug === slug)!.template;
/** A ready-made one whose author had the reminder on. */
const suggesting = (): TemplateFile => {
	const t = gallery('meditation');
	return { ...t, habit: { ...t.habit, remind: true } };
};
const form = (fields: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
};

describe('a reminder a template suggests', () => {
	it('stays off when added as it comes, from a row', () => {
		const tpl = suggesting();
		const add = readAddForm(form({ plain: 'on', addAreas: 'on' }), tpl);
		expect(add.remind).toBe(false);
		const r = addTemplate(me, add.tpl, { today, ...add }) as AddResult;
		expect(getHabitForm(me, r.habitId)!.remind).toBe(false);
	});
	it('is on only when the person ticks Remind me', () => {
		const tpl = suggesting();
		const add = readAddForm(form({ remind: 'on', addAreas: 'on', name: 'Sit' }), tpl);
		expect(add.remind).toBe(true);
		const r = addTemplate(me, add.tpl, { today, ...add }) as AddResult;
		expect(getHabitForm(me, r.habitId)!.remind).toBe(true);
		expect(readAddForm(form({ addAreas: 'on' }), tpl).remind).toBe(false);
	});
});

it('a template it can’t add names the habit and what is wrong with it', () => {
	const tpl = gallery('reading');
	const broken = { ...tpl, habit: { ...tpl.habit, name: 'Read', schedule: null } } as TemplateFile;
	const r = addTemplate(me, broken, { today });
	expect(r).toHaveProperty('error');
	expect((r as { error: string }).error).toMatch(/^The template can't be added: “Read”: .+\. Nothing was changed\.$/);
});

it('a broken file says where, what is wrong, and what to do next', () => {
	const c = checkTemplate(JSON.stringify({ format: TEMPLATE_FORMAT, version: TEMPLATE_VERSION, name: 'x', habit: {} }));
	expect(c.ok).toBe(false);
	if (!c.ok) expect(c.why).toMatch(/^That template is broken at habit › \S+: .+\. Nothing was changed\. Ask whoever made it for the file again, or make the habit by hand\.$/);
});

describe('your templates', () => {
	it('Remove takes one out, and its Undo puts it back as it was', () => {
		const id = saveTemplate(me, gallery('journaling'));
		const removed = removeSavedTemplate(me, id)!;
		expect(removed).toMatchObject({ id, name: gallery('journaling').name });
		expect(getSavedTemplate(me, id)).toBeNull();
		expect(removeSavedTemplate(me, id)).toBeNull();
		// Its Undo goes through the browser and back, as JSON.
		expect(putBackSavedTemplate(me, JSON.parse(JSON.stringify(removed)))).toEqual({ name: removed.name });
		expect(getSavedTemplate(me, id)?.template.name).toBe(gallery('journaling').name);
		expect(listSavedTemplates(me).filter((s) => s.id === id)).toHaveLength(1);
	});
	it('Keep as a template saves a habit in one press, as the Share page starts', () => {
		const started = startHabit(me, readHabit('read 10 pages every evening', getUnits(me)), today);
		if ('error' in started) throw new Error(started.error);
		const sc = shareContext(me, started.habit)!;
		const r = sharedFile(me, started.habit, shareStart(sc.habit.name, sc.ctx));
		if ('error' in r) throw new Error(r.error);
		expect(r.file).toMatchObject({ name: 'Read', questions: [] });
		expect(getSavedTemplate(me, saveTemplate(me, r.file))?.template.habit.name).toBe('Read');
	});
	it('puts back the file as the server reads it, with its own name, not what the browser sent', () => {
		const id = saveTemplate(me, gallery('journaling'));
		const removed = removeSavedTemplate(me, id)!;
		const sent = { ...JSON.parse(JSON.stringify(removed)), name: 'Something else' };
		sent.file = { ...sent.file, extra: '<b>not part of a template</b>' };
		expect(putBackSavedTemplate(me, sent)).toEqual({ name: gallery('journaling').name });
		const row = db.select().from(savedTemplate).where(eq(savedTemplate.id, id)).get()!;
		expect(row.name).toBe(gallery('journaling').name);
		expect(row.file).not.toHaveProperty('extra');
		expect(row.file).toEqual(templateFile.parse(gallery('journaling')));
	});
	it('puts back nothing that isn’t a template', () => {
		expect(putBackSavedTemplate(me, null)).toHaveProperty('error');
		expect(putBackSavedTemplate(me, { id: crypto.randomUUID(), name: 'x', file: { nope: 1 }, createdAt: new Date().toISOString() })).toHaveProperty('error');
	});
});

describe('changed on its page before adding', () => {
	let you: string;
	beforeAll(async () => {
		you = await createAccount('templates-change', 'correct horse battery');
	});
	const fields = (entries: [string, string][]) => {
		const f = new FormData();
		for (const [k, v] of entries) f.append(k, v);
		return f;
	};
	const added = (entries: [string, string][]) => {
		const add = readAddForm(fields([['addAreas', 'on'], ...entries]), gallery('push-pull-legs'));
		const r = addTemplate(you, add.tpl, { today, ...add });
		if ('error' in r) throw new Error(r.error);
		return { r, form: getHabitForm(you, r.habitId)! };
	};
	const taskNames = (ids: string[]) => ids.map((id) => db.select({ name: task.name }).from(task).where(eq(task.id, id)).get()!.name);
	const yourTasks = () => db.select({ id: task.id }).from(task).where(eq(task.accountId, you)).all();

	it('adds its Tasks with the names given, and leaves out those left out', () => {
		const { r, form } = added([
			['task_curl', 'Hammer curl'],
			['skip', 'calf'],
			['skip', 'push']
		]);
		const names = taskNames(r.made.tasks);
		expect(names).toContain('Hammer curl');
		expect(names).not.toContain('Biceps curl');
		expect(names).not.toContain('Calf raise');
		expect(names).not.toContain('Triceps pushdown');
		expect(r.created).toBe(7);
		expect(new Set(form.variants.flatMap((v) => v.slots.map((s) => s.taskId))).size).toBe(7);
	});
	it('goes in the Area picked: one of yours, the one it suggests, or none; its Tasks go with it', () => {
		const learning = listAreas(you).find((a) => a.name === 'Learning')!.id;
		const mine = added([['area', learning]]);
		expect(mine.form.areaId).toBe(learning);
		expect(db.select({ areaId: task.areaId }).from(task).where(eq(task.id, mine.r.made.tasks[0])).get()!.areaId).toBe(learning);
		expect(added([['area', '']]).form.areaId).toBeNull();
		const fitness = listAreas(you).find((a) => a.name === 'Fitness')!.id;
		expect(added([['area', SUGGESTED_AREA]]).form.areaId).toBe(fitness);
		// A form with no pick keeps the template's own, as before.
		expect(added([]).form.areaId).toBe(fitness);
	});
	it('makes the Area it suggests when picked, even with Add the Areas off', () => {
		const ppl = gallery('push-pull-legs');
		const tpl = { ...ppl, meta: { ...ppl.meta!, area: 'Strength work' } };
		const add = readAddForm(fields([['area', SUGGESTED_AREA]]), tpl);
		expect(add.addAreas).toBe(false);
		const r = addTemplate(you, add.tpl, { today, ...add }) as AddResult;
		expect(listAreas(you).find((a) => a.id === getHabitForm(you, r.habitId)!.areaId)?.name).toBe('Strength work');
	});
	it('refuses an Area that is gone, and adds nothing', () => {
		const before = yourTasks().length;
		const add = readAddForm(fields([['area', crypto.randomUUID()]]), gallery('reading'));
		expect(addTemplate(you, add.tpl, { today, ...add })).toEqual({ error: 'The Area picked for it is gone. Pick another, or None. Nothing was changed.' });
		expect(yourTasks()).toHaveLength(before);
	});
	it('answers with the habit, for Add and change it to open', () => {
		const add = readAddForm(fields([]), gallery('reading'));
		const r = addTemplate(you, add.tpl, { today, ...add }) as AddResult;
		expect(addedAnswer(r, null, null)).toMatchObject({ habitId: r.habitId, path: '/habits' });
	});
});
