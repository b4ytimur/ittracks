// What setup says things by: a Task's name comes only from the account's own Library, and the guide says that a
// turned-off measure's name is free for a new one, as the measure change finds it.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '../db';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { saveTask } from '../repo/tasks';
import { taskForm } from '#lib/forms.ts';
import { appActor, type Actor } from './actor';
import { runAction } from './actions';
import { taskName } from './setup-account';
import { setupGuide } from './setup-guide';

let me: string;
let other: string;
let app: Actor;
type Answer = Record<string, unknown> & { summary: string[] };
const setup = (changes: unknown[], more: Record<string, unknown> = {}) => runAction(app, 'setup', { changes, ...more }) as Answer;
const newTask = (accountId: string, name: string) => saveTask(accountId, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('setup-names', 'correct horse battery');
	other = await createAccount('setup-names-other', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
});

describe('a Task by its name', () => {
	it('comes from this account only: another account’s Task is said by the id given', () => {
		const mine = newTask(me, 'Stretch the calves');
		const theirs = newTask(other, 'Someone else’s Task');
		expect(taskName(me, mine)).toBe('Stretch the calves');
		expect(taskName(me, theirs)).toBe(theirs);
		expect(taskName(other, theirs)).toBe('Someone else’s Task');
	});

	it('is what deleting one of this account’s Tasks says', () => {
		newTask(me, 'Fold the laundry');
		expect(setup([{ op: 'delete', task: 'fold the laundry' }]).summary[0]).toBe('Delete the Task “Fold the laundry” with everything logged in it');
	});
});

describe('a turned-off measure', () => {
	it('the guide says its name is free for a new one (setup.test.ts: the name finds the one on the list)', () => {
		const ops = setupGuide('overview') as unknown as { changes: Record<string, string> };
		expect(ops.changes.measure).toMatch(/A turned-off measure no longer holds its name: set may add a new one with it/);
	});
});
