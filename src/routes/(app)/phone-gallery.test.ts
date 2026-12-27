// The Gallery, a template, Identities and a Task's page on a phone: a line for each goal, a line for each sentence, and how
// a Task goes over its folded parts, with the rest in sheets. A wider screen draws them as it did.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { entry, habitIdentity, occurrence } from '#lib/server/db/schema.ts';
import { createAccount } from '#lib/server/auth.ts';
import { takePack } from '#lib/server/packs.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { identityFor } from '#lib/server/repo/identities.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { userToday } from '#lib/server/today.ts';
import { addDays } from '#lib/engine/dates.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';
import { load as galleryLoad } from './gallery/+page.server';
import { load as templateLoad } from './gallery/[slug]/+page.server';
import { load as identitiesLoad } from './identities/+page.server';
import { load as taskLoad } from './library/[id]/+page.server';
import Gallery from './gallery/+page.svelte';
import Template from './gallery/[slug]/+page.svelte';
import Identities from './identities/+page.svelte';
import Task from './library/[id]/+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/'), data: {} } }));

let me: string;
let today: string;
let press: string;
let water: string;
const id = () => crypto.randomUUID();
const run = (load: unknown, path: string, params: Record<string, string> = {}) =>
	(load as (e: unknown) => Record<string, unknown>)({ locals: { account: { id: me } }, params, url: new URL(`http://localhost${path}`), cookies: { get: () => undefined } });
const draw = (page: unknown, data: unknown, phone = true) =>
	(render as (c: unknown, o: unknown) => { body: string })(page, { props: { data, form: null }, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');
/** What stands on the page itself, its sheets closed: a sheet can hold others. */
const seen = (b: string) => {
	let deep = 0;
	return b.split(/(<dialog[^>]*>|<\/dialog>)/).filter((x) => (x.startsWith('<dialog') ? (deep++, false) : x === '</dialog>' ? (deep--, false) : !deep)).join('');
};
const words = (b: string) => b.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const folds = (b: string) => [...b.matchAll(/<span class="fold-name">([^<]*)(?:<span class="fold-says[^>]*>([^<]*)<\/span>)?/g)].map((m) => [m[1], m[2] ?? '']);
/** A template's rows: what is asked, and the answer it has now where the row says it. */
const rows = (b: string) => [...b.matchAll(/class="ob-row" aria-expanded="(true|false)"[^>]*><span class="label">([^<]*)<\/span><span class="ob-now">([^<]*)</g)].map((m) => `${m[2]}: ${m[3]}${m[1] === 'true' ? ' (open)' : ''}`);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('phone-gallery', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	takePack(me, 'gym');
	today = userToday(me);
	const [kg, reps, v, slot] = [id(), id(), id(), id()];
	const sets = { repeats: true };
	press = saveTask(me, null, taskForm.parse({ name: 'Bench press', notes: 'Feet flat.', restTimerEnabled: true, restTimerSeconds: 120, tags: [], parts: [], metrics: [{ id: kg, name: 'Weight', type: 'number', unit: 'kg', ...sets }, { id: reps, name: 'Reps', type: 'count', unit: '', times: true, ...sets }] }))!;
	water = saveTask(me, null, taskForm.parse({ name: 'Drink water', restTimerEnabled: false, restTimerSeconds: 90, tags: [], parts: [], metrics: [] }))!;
	const start = addDays(today, -20);
	const gym = saveHabit(me, null, habitForm.parse({ name: 'Gym', direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [{ id: slot, taskId: press, fillRule: null, sets: 3, targets: {} }] }], schedule: { kind: 'interval', every: 1, start, variantId: v } }), today)!;
	// Two sessions, and today's the one this week always holds.
	for (const [ago, weight] of [[10, 60], [0, 62.5]] as const) {
		const o = id();
		db.insert(occurrence).values({ id: o, habitId: gym, variantId: v, date: addDays(today, -ago), status: 'done', level: 'target' }).run();
		for (const n of [8, 8, 7]) db.insert(entry).values({ id: id(), occurrenceId: o, taskId: press, path: slot, values: { [kg]: weight, [reps]: n }, sortOrder: 0 }).run();
	}
	db.insert(habitIdentity).values({ habitId: gym, identityId: identityFor(me, 'I am someone who trains.') }).run();
	identityFor(me, 'I am a reader.');
});

describe('the Gallery on a phone', () => {
	it('is a folded line for each goal with how many it holds, and the box waits behind the last row', () => {
		const b = seen(draw(Gallery, run(galleryLoad, '/gallery')));
		expect(folds(b).map(([t]) => t)).toEqual(['Get stronger', 'Move more', 'Learn something', 'Feel better', 'Calm the mind', 'Find a rhythm', 'Stop something']);
		expect(b).toMatch(/<span class="fold-name">Get stronger<\/span><span class="meta num">\d+</);
		expect(b).toContain('Not here? Say it in a line');
		expect(b).toContain('type="search"');
		expect(b).not.toMatch(/<select|id="gallery-say"/);
	});
	it('on a pack lists its habits, each with a + that adds it and a name that opens it', () => {
		const b = seen(draw(Gallery, run(galleryLoad, '/gallery?pack=gym')));
		expect(folds(b)).toEqual([]);
		expect(b).toMatch(/<a class="name[^"]*" href="\/gallery\/beginner-5x5" aria-haspopup="dialog">Beginner 5x5 strength<\/a>/);
		expect(b).toMatch(/class="log-circle[^>]*aria-label="Add[^"]*Beginner 5x5 strength/);
		expect(b).toContain('Habits that use Gym');
	});
	it('has its filters in the ⋯, each with what it lets through', () => {
		const b = draw(Gallery, run(galleryLoad, '/gallery'));
		expect(words(b)).toMatch(/Days a week Any days .*Time a day Any time .*What it needs Anything .*Show \d+/);
	});
	it('keeps its groups, filters and box in place on a wider screen', () => {
		const b = draw(Gallery, run(galleryLoad, '/gallery'), false);
		expect(b.match(/<select/g)!.length).toBeGreaterThanOrEqual(2);
		expect(b).toContain('id="gallery-say"');
		expect(b).not.toMatch(/fold-lines|<dialog/);
	});
});

describe('a template on a phone', () => {
	const page = (slug: string, phone = true) => draw(Template, run(templateLoad, `/gallery/${slug}`, { slug }), phone);
	it('asks in rows that say the answer they have, and folds what it adds', () => {
		const b = page('running-3');
		expect(rows(b)).toEqual([expect.stringMatching(/^Which days.*: Tue, Thu, Sun$/), 'Goes in: Fitness']);
		expect(b).toMatch(/<summary[^>]*>.*?What it adds<\/summary>/);
		expect(b).not.toContain('Add and change it opens');
	});
	it('sends the same as a wider screen does, whatever is folded', () => {
		const names = (b: string) => [...b.matchAll(/<input[^>]*\bname="([^"]+)"/g)].map((m) => m[1]).sort();
		for (const slug of ['running-3', 'reading', 'beginner-5x5', 'quit-smoking']) expect(names(page(slug)), slug).toEqual(names(page(slug, false)));
	});
	it('keeps its questions open on a wider screen', () => {
		const b = page('running-3', false);
		expect(rows(b)).toEqual([]);
		expect(b).toContain('Add and change it opens');
	});
});

describe('Identities on a phone', () => {
	it('is one list, a sentence a row with its habits and its week', () => {
		const all = draw(Identities, run(identitiesLoad, '/identities'));
		const b = seen(all);
		expect(b).toMatch(/<button type="button" class="name[^"]*" aria-haspopup="dialog">I am someone who trains\.<\/button>/);
		expect(words(b)).toContain('I am someone who trains. Gym · once this week');
		expect(words(b)).toContain('I am a reader. No habit stands for it yet');
		// Written in a sheet the bar's + opens.
		expect(all).toMatch(/<h2 class="sheet-title"[^>]*>New identity<\/h2>/);
		expect(b).not.toMatch(/aria-label="Move |Delete|\+ Habit/);
	});
	it('keeps every sentence open to change on a wider screen', () => {
		const b = draw(Identities, run(identitiesLoad, '/identities'), false);
		expect(b).toContain('Take Gym off “I am someone who trains.”');
		expect(b).toMatch(/aria-label="Move I am a reader\./);
		expect(b).not.toMatch(/day-list|<dialog/);
	});
});

describe("a Task's page on a phone", () => {
	const page = (task: string, phone = true) => draw(Task, run(taskLoad, `/library/${task}`, { id: task }), phone);
	it('opens with how it goes, then says what each part holds', () => {
		const b = seen(page(press));
		expect(b).toMatch(/goes-figure">62\.5 kg<\/span> <span class="meta">last time, 8, 8 and 7</);
		expect(b).toMatch(/<span class="meta">best estimated 1RM</);
		expect(b.match(/<circle/g)).toHaveLength(2);
		expect(folds(b)).toEqual([
			['Last times', expect.stringMatching(/ · 62\.5 kg × 8, 8, 7$/)],
			['Records and charts', 'Records · Estimated 1RM · Volume per week'],
			['What you log', 'Weight and reps, each set'],
			['How to', 'Feet flat.'],
			['About', 'Area, Collections and tags']
		]);
		expect(words(b)).toContain('In Gym · logged 2 times');
		expect(b).not.toMatch(/su-lines|save-type|task-history/);
	});
	it('offers what it doesn’t have under Add a line, and its name in the ⋯', () => {
		const b = words(page(press));
		expect(b).toContain('Steps and Tasks inside it Steps to tick off, and Tasks logged with it Save these fields as a Task type');
		expect(b).toMatch(/Rename .*Use in a new habit .*Duplicate .*Archive .*Delete/);
	});
	it('with nothing logged starts with its parts, and can start from a type', () => {
		const b = seen(page(water));
		expect(b).not.toContain('goes-figure');
		expect(folds(b)).toEqual([['What you log', 'Nothing to fill in: you tick it off'], ['About', 'Area, Collections and tags']]);
		expect(b).toContain('Start from a type');
	});
	it('keeps its open lines and its charts on a wider screen', () => {
		const b = page(press, false);
		expect(b).toContain('su-lines');
		expect(b).toContain('task-history');
		expect(b).not.toMatch(/fold-lines|goes-figure|<dialog/);
	});
});
