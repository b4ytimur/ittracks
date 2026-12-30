// What a person does in the app, through the functions its pages call.
import fc from 'fast-check';
import { addDays } from '#lib/engine/dates.ts';
import type { Schedule } from '#lib/engine/schedule.ts';
import { scheduleStartBy } from '#lib/engine/unlogged.ts';
import type { ScheduleForm } from '#lib/forms.ts';
import { and, asc, eq } from 'drizzle-orm';
import { ActionError } from '../../core/actor';
import { buildDay, occurrenceFor } from '../../core/day';
import { exportJson, importReplace, type ExportFile } from '../../core/export';
import { GONE, logDone, logSkip, logUndo, logValue, plusOcc, writeLogNote } from '../../core/log';
import { db } from '../../db';
import { occurrence, pause, variant } from '../../db/schema';
import { archiveHabit, moveHabit, unarchiveHabit } from '../../habit-actions';
import { PastEditError } from '../../history';
import { addPause, changePause, removePause } from '../../pauses';
import { deleteHabit, getHabitForm, saveHabit } from '../../repo/habits';
import { isRoutine } from '../../rollup';
import { loadToday, settleAll, syncTree } from '../../today';
import { trash, untrash } from '../../trash';
import { HABIT_NAMES, type AppCopy, type HabitName } from './app-copy';
import type { Step } from './app-group';
import { ACCOUNT } from './world';

const turns = (variantId: string, start: string, onMiss: 'wait' | 'skip'): ScheduleForm => ({ kind: 'rotation', step: 'variant', order: [{ variantId, restDays: 2 }], onMiss, weekdays: [], start });
/** The plans a habit can be given from today on. */
const PLANS = {
	daily: (variantId, start) => ({ kind: 'interval', every: 1, start, variantId }),
	'other day': (variantId, start) => ({ kind: 'interval', every: 2, start, variantId }),
	weekend: (variantId) => ({ kind: 'weekly', days: { 6: variantId, 0: variantId } }),
	'twice a week': (variantId) => ({ kind: 'frequency', times: 2, period: 'week', variantId }),
	'ten times a month': (variantId) => ({ kind: 'frequency', times: 10, period: 'month', variantId }),
	'two days after it was done': (variantId, start) => turns(variantId, start, 'wait'),
	'every third day, from the last one done': (variantId, start) => turns(variantId, start, 'skip'),
	'three days in a row, then twice a week': (variantId, start) => ({
		kind: 'phases',
		start,
		phases: [
			{ length: 3, unit: 'day', schedule: { kind: 'interval', every: 1, start, variantId } },
			{ length: null, unit: 'week', schedule: { kind: 'frequency', times: 2, period: 'week', variantId } }
		]
	})
} satisfies Record<string, (variantId: string, start: string) => ScheduleForm>;
type PlanName = keyof typeof PLANS;
const aPlan = fc.constantFrom(...(Object.keys(PLANS) as PlanName[]));
const reach = { applies: fc.constantFrom(undefined, undefined, undefined, 'past' as const) };

type Level = 'minimum' | 'target' | 'stretch';
interface On {
	h: HabitName;
	/** Days back from today. */
	ago: number;
}
export type Act =
	| ({ k: 'done'; level: Level | null } & On)
	| ({ k: 'skip' } & On)
	| ({ k: 'undo'; clear: boolean } & On)
	| ({ k: 'value'; n: number; mode: 'add' | 'set' } & On)
	| ({ k: 'note'; text: string } & On)
	| ({ k: 'log anyway' } & On)
	| { k: 'plus'; by: 1 | -1 }
	| { k: 'open' }
	/** `applies`: its past days count anew by it too. */
	| { k: 'schedule'; h: HabitName; to: PlanName; applies?: 'past' }
	/** It started so many days ago. `along`: a plan that counts from a day goes back with it, as on its page. */
	| { k: 'started'; h: HabitName; ago: number; along: boolean }
	| { k: 'targets'; min: number | null; target: number }
	| { k: 'levels'; on: boolean }
	| { k: 'times'; on: boolean }
	| { k: 'done at'; ago: number; at: '08:00' | '20:00' | 'any' | 'all'; level: Level | null }
	| { k: 'delete'; h: HabitName }
	| { k: 'archive'; h: HabitName; on: boolean }
	| { k: 'trash'; h: HabitName; on: boolean }
	| { k: 'minimum counts'; h: HabitName; on: boolean }
	| { k: 'unlogged'; h: HabitName; rule: 'missed' | 'ignore' }
	| { k: 'rule'; h: 'health' | 'morning'; target: number | null; minimum: number | null }
	| { k: 'move'; h: HabitName; into: HabitName | null; applies: 'today' | 'past' }
	| { k: 'pause'; h: HabitName | null; from: number; days: number }
	| { k: 'change pause'; n: number; from: number; days: number }
	| { k: 'end pause'; n: number }
	| { k: 'back up' }
	| { k: 'restore' };
export type AppOp = Step<Act>;

const sync: AppOp = { r: 0, k: 'sync' };
/** Histories that once ended with devices that didn't agree, or with days nobody would expect. `ends`: how some days end, on every device. */
export const HISTORIES: { name: string; size?: number; ops: AppOp[]; ends?: Record<string, object | null> }[] = [
	{
		name: 'a habit in a routine that ignores unlogged days is logged where the routine had no day',
		ops: [{ r: 0, k: 'unlogged', h: 'morning', rule: 'ignore' }, { r: 1, k: 'done', h: 'floss', ago: 1, level: null }, { r: 0, k: 'open' }, { r: 1, k: 'open' }],
		ends: { '2026-12-13 floss': { status: 'done' }, '2026-12-13 morning': null, '2026-12-13 meditate': null }
	},
	{
		name: 'both habits of such a routine are logged, on two devices',
		ops: [{ r: 0, k: 'unlogged', h: 'morning', rule: 'ignore' }, sync, { r: 0, k: 'done', h: 'floss', ago: 1, level: null }, { r: 1, k: 'done', h: 'meditate', ago: 1, level: null }],
		ends: { '2026-12-13 morning': { status: 'done', rollup: '{"done":2,"total":2}' } }
	},
	{
		name: 'a routine loses its habit on one device and is done on the other',
		ops: [{ r: 1, k: 'delete', h: 'meditate' }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }],
		ends: { '2026-12-14 morning': null }
	},
	{
		name: 'a routine that was done keeps its days when the habit that made them is deleted',
		ops: [{ r: 0, k: 'done', h: 'meditate', ago: 0, level: null }, sync, { r: 1, k: 'delete', h: 'meditate' }],
		ends: { '2026-12-14 morning': { status: 'done' } }
	},
	{
		name: 'a routine is deleted after its schedule changed',
		ops: [{ r: 0, k: 'open' }, { r: 0, k: 'schedule', h: 'morning', to: 'other day' }, sync, { r: 1, k: 'delete', h: 'morning' }],
		ends: { '2026-12-10 meditate': { status: 'missed' }, '2026-12-11 meditate': { status: 'missed' } }
	},
	{
		name: 'a target changes on one device while the other logs',
		ops: [{ r: 0, k: 'open' }, { r: 0, k: 'plus', by: 1 }, { r: 0, k: 'publish' }, { r: 0, k: 'deliver', n: 0 }, { r: 0, k: 'pass', hours: 48 }, { r: 1, k: 'pull' }, { r: 1, k: 'open' }, { r: 0, k: 'targets', min: 2, target: 3 }],
		ends: { '2026-12-14 water': { status: 'missed' } }
	},
	{
		name: 'a target goes up on one device while the other finishes against the old one',
		ops: [{ r: 0, k: 'targets', min: null, target: 4 }, { r: 1, k: 'minimum counts', h: 'water', on: false }, { r: 1, k: 'done', h: 'water', ago: 0, level: null }, sync, { r: 0, k: 'pass', hours: 24 }],
		ends: { '2026-12-14 water': { status: 'done' } }
	},
	{
		name: 'a target goes down on one device while the other falls short of the old one',
		ops: [{ r: 0, k: 'minimum counts', h: 'water', on: false }, sync, { r: 1, k: 'targets', min: null, target: 1 }, { r: 0, k: 'open' }, { r: 0, k: 'plus', by: 1 }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }],
		ends: { '2026-12-14 water': { status: 'done' } }
	},
	{
		name: 'a routine was paused, and so were the habits that follow it',
		ops: [{ r: 0, k: 'open' }, { r: 1, k: 'open' }, { r: 0, k: 'pause', h: 'morning', from: -5, days: 3 }],
		ends: { '2026-12-10 morning': null, '2026-12-10 meditate': null, '2026-12-13 meditate': { status: 'missed' } }
	},
	{
		name: 'a routine loses every habit in it after one was logged',
		ops: [{ r: 0, k: 'done', h: 'meditate', ago: 1, level: null }, { r: 0, k: 'open' }, { r: 1, k: 'delete', h: 'meditate' }, { r: 1, k: 'delete', h: 'floss' }]
	},
	{
		name: 'a routine loses every habit in it and is done, while it still counts them on the other',
		ops: [{ r: 1, k: 'open' }, { r: 0, k: 'delete', h: 'meditate' }, { r: 0, k: 'delete', h: 'floss' }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }],
		ends: { '2026-12-14 morning': { status: 'done' } }
	},
	{
		name: 'a habit changes on one device while its group is open on the other',
		ops: [{ r: 0, k: 'pass', hours: 24 }, { r: 1, k: 'unlogged', h: 'read', rule: 'ignore' }, { r: 0, k: 'done', h: 'water', ago: 0, level: null }, { r: 0, k: 'open' }],
		ends: { 'Today health': { group: { done: 1, total: 2 } } }
	},
	{
		name: 'a habit becomes due today on one device while Today is open on the other',
		ops: [{ r: 0, k: 'done', h: 'water', ago: 0, level: null }, { r: 1, k: 'schedule', h: 'read', to: 'daily' }, { r: 0, k: 'open' }],
		ends: { 'Today health': { group: { done: 1, total: 2 } } }
	},
	{
		name: 'a habit is archived on one device while the other goes on counting its days',
		ops: [{ r: 0, k: 'archive', h: 'water', on: true }, { r: 1, k: 'pass', hours: 48 }, { r: 1, k: 'open' }],
		ends: { '2026-12-13 water': { status: 'missed' }, '2026-12-14 water': null, '2026-12-15 water': null }
	},
	{
		name: 'a habit was in the archive for a day on one device',
		ops: [{ r: 0, k: 'archive', h: 'water', on: true }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'archive', h: 'water', on: false }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }],
		ends: { '2026-12-13 water': { status: 'missed' }, '2026-12-14 water': null, '2026-12-15 water': { status: 'missed' } }
	},
	{
		name: 'a group is archived on one device while a habit in it is done on the other',
		ops: [{ r: 0, k: 'archive', h: 'health', on: true }, { r: 1, k: 'done', h: 'water', ago: 0, level: null }],
		ends: { '2026-12-14 health': { status: 'done' } }
	},
	{
		name: 'a habit is archived with some of today logged, before the other device counted the days up to then',
		ops: [{ r: 0, k: 'targets', min: 2, target: 3 }, { r: 0, k: 'open' }, { r: 0, k: 'plus', by: 1 }, { r: 0, k: 'archive', h: 'water', on: true }, { r: 0, k: 'pass', hours: 48 }],
		ends: { '2026-12-13 water': { status: 'missed' }, '2026-12-14 water': { status: 'skipped' }, '2026-12-15 water': null }
	},
	{
		name: 'a habit in a routine is archived, and an older day of the routine is counted again',
		ops: [{ r: 0, k: 'done', h: 'floss', ago: 6, level: null }, { r: 0, k: 'archive', h: 'meditate', on: true }, { r: 1, k: 'open' }],
		ends: { '2026-12-10 meditate': { status: 'missed' }, '2026-12-14 meditate': null }
	},
	{
		name: 'a routine is done on one device and paused on the other',
		ops: [{ r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }, { r: 1, k: 'pause', h: 'morning', from: 0, days: 6 }, { r: 0, k: 'open' }],
		ends: { '2026-12-15 morning': { status: 'done', rollup: '{"done":1,"total":1}' }, '2026-12-15 meditate': { status: 'done', extra: 1 } }
	},
	{
		name: 'a habit of its own days is done in a routine that is paused on the other device',
		ops: [{ r: 0, k: 'done', h: 'floss', ago: 1, level: null }, { r: 1, k: 'pause', h: 'morning', from: -1, days: 5 }],
		ends: { '2026-12-13 morning': { status: 'done', rollup: '{"done":1,"total":1}' }, '2026-12-13 meditate': null }
	},
	{
		name: 'a vacation is made shorter',
		ops: [{ r: 0, k: 'pause', h: null, from: -5, days: 4 }, sync, { r: 1, k: 'change pause', n: 0, from: -2, days: 1 }],
		ends: { '2026-12-10 water': { status: 'missed' }, '2026-12-13 water': null }
	},
	{
		name: 'two vacations overlap',
		ops: [{ r: 1, k: 'pause', h: null, from: 0, days: 2 }, { r: 0, k: 'skip', h: 'water', ago: 0 }, { r: 0, k: 'pause', h: null, from: 0, days: 1 }]
	},
	{
		name: 'three times a week, done on two devices',
		ops: [{ r: 0, k: 'done', h: 'run', ago: 0, level: null }, { r: 1, k: 'done', h: 'run', ago: 2, level: null }, { r: 0, k: 'done', h: 'run', ago: 3, level: null }],
		ends: { '2026-12-12 run': { status: 'done' }, '2026-12-13 run': { status: 'missed' } }
	},
	{
		name: 'a habit is skipped on one device, and its day judged on the other',
		ops: [{ r: 0, k: 'skip', h: 'water', ago: 0 }, { r: 1, k: 'pass', hours: 24 }, { r: 1, k: 'open' }],
		ends: { '2026-12-14 water': { status: 'skipped' } }
	},
	{
		name: 'a value set lower on a past day, and undone on the other device',
		ops: [{ r: 0, k: 'done', h: 'water', ago: 1, level: null }, sync, { r: 0, k: 'value', h: 'water', ago: 1, n: 0, mode: 'set' }, sync, { r: 1, k: 'undo', h: 'water', ago: 1, clear: true }],
		ends: { '2026-12-13 water': { status: 'missed' } }
	},
	{
		name: 'a new device starts while the others go on, and an older day is changed on it',
		ops: [{ r: 0, k: 'done', h: 'water', ago: 2, level: null }, { r: 1, k: 'done', h: 'floss', ago: 1, level: null }, { r: 0, k: 'open' }, { r: 0, k: 'newcomer' }, { r: 1, k: 'publish' }, { r: 0, k: 'skip', h: 'water', ago: 1 }, { r: 2, k: 'undo', h: 'water', ago: 2, clear: true }],
		ends: { '2026-12-12 water': { status: 'missed' }, '2026-12-13 water': { status: 'skipped' }, '2026-12-13 floss': { status: 'done' } }
	},
	{
		name: 'a note on a day of a routine that ignores unlogged days on the other device',
		ops: [{ r: 0, k: 'unlogged', h: 'morning', rule: 'ignore' }, { r: 0, k: 'publish' }, { r: 1, k: 'note', h: 'meditate', ago: 1, text: 'a' }],
		ends: { '2026-12-13 morning': null, '2026-12-13 meditate': { status: 'due', notes: 'a' } }
	},
	{
		name: 'the log of a paused routine is opened',
		ops: [{ r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'pause', h: 'morning', from: -2, days: 1 }, { r: 0, k: 'note', h: 'morning', ago: 2, text: '' }],
		ends: { '2026-12-13 morning': null, '2026-12-13 floss': { status: 'missed' } }
	},
	{
		name: 'a noted day is paused on one device',
		ops: [{ r: 0, k: 'note', h: 'water', ago: 2, text: 'b' }, sync, { r: 1, k: 'pause', h: null, from: -3, days: 3 }],
		ends: { '2026-12-12 water': { status: 'due', notes: 'b' }, '2026-12-13 water': null }
	},
	{
		name: 'the one habit logged in a routine is undone after the other device worked out the routine',
		ops: [{ r: 0, k: 'skip', h: 'floss', ago: 1 }, { r: 0, k: 'pause', h: null, from: -1, days: 2 }, sync, { r: 0, k: 'undo', h: 'floss', ago: 1, clear: true }],
		ends: { '2026-12-13 floss': null, '2026-12-13 morning': null }
	},
	{
		name: 'a backup from before a habit was logged, then deleted on the other device, is restored',
		ops: [{ r: 0, k: 'back up' }, { r: 0, k: 'done', h: 'floss', ago: 1, level: null }, { r: 0, k: 'done', h: 'floss', ago: 0, level: null }, sync, { r: 1, k: 'delete', h: 'floss' }, sync, { r: 0, k: 'restore' }],
		ends: { '2026-12-13 floss': { status: 'missed' }, '2026-12-14 floss': null }
	},
	{
		name: 'the same, all before anything is sent, with a pause of that habit too',
		ops: [sync, { r: 0, k: 'back up' }, { r: 0, k: 'done', h: 'floss', ago: 1, level: null }, sync, { r: 0, k: 'pause', h: 'floss', from: -4, days: 2 }, { r: 0, k: 'delete', h: 'floss' }, { r: 0, k: 'restore' }],
		ends: { '2026-12-13 floss': { status: 'missed' }, '2026-12-11 floss': { status: 'missed' } }
	},
	{
		name: 'the day turns in a routine that ignores unlogged days, where all that was due in it was done',
		ops: [{ r: 1, k: 'unlogged', h: 'morning', rule: 'ignore' }, { r: 1, k: 'done', h: 'meditate', ago: 0, level: null }, { r: 1, k: 'schedule', h: 'floss', to: 'twice a week' }, { r: 1, k: 'publish' }, { r: 0, k: 'pass', hours: 24 }],
		ends: { '2026-12-14 morning': { status: 'done', rollup: '{"done":1,"total":1}' }, '2026-12-14 floss': null }
	},
	{
		name: 'a habit is skipped in a paused routine, and the backup restored has the pause again',
		ops: [{ r: 1, k: 'pause', h: 'morning', from: 0, days: 1 }, { r: 1, k: 'skip', h: 'meditate', ago: 0 }, sync, { r: 0, k: 'back up' }, { r: 0, k: 'end pause', n: 0 }, { r: 0, k: 'publish' }, { r: 0, k: 'restore' }],
		ends: { '2026-12-14 meditate': { status: 'skipped', extra: 1 }, '2026-12-14 morning': null }
	},
	{
		name: 'a backup is restored from before the app had worked out a day of a routine',
		ops: [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'today' }, { r: 0, k: 'pause', h: null, from: 0, days: 1 }, { r: 0, k: 'pass', hours: 48 }, { r: 0, k: 'skip', h: 'water', ago: 1 }, { r: 0, k: 'back up' }, { r: 0, k: 'publish' }, { r: 0, k: 'restore' }],
		ends: { '2026-12-15 water': { status: 'skipped' }, '2026-12-15 morning': { status: 'skipped' } }
	},
	{
		name: 'the same, and it gets something from the other device first',
		ops: [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'today' }, { r: 0, k: 'pause', h: null, from: 0, days: 1 }, { r: 0, k: 'pass', hours: 48 }, { r: 0, k: 'skip', h: 'water', ago: 1 }, { r: 0, k: 'back up' }, { r: 0, k: 'publish' }, { r: 1, k: 'note', h: 'run', ago: 5, text: 'a' }, { r: 1, k: 'publish' }, { r: 0, k: 'deliver', n: 1 }, { r: 0, k: 'restore' }, { r: 0, k: 'pull' }],
		ends: { '2026-12-15 water': { status: 'skipped' }, '2026-12-15 morning': { status: 'skipped' } }
	},
	{
		name: 'a group loses its only habit on one device, and gets it back from a backup on the other',
		ops: [{ r: 0, k: 'value', h: 'water', ago: 0, n: 3, mode: 'add' }, { r: 0, k: 'back up' }, { r: 0, k: 'restore' }, { r: 0, k: 'move', h: 'water', into: null, applies: 'today' }, { r: 1, k: 'open' }, sync, { r: 0, k: 'restore' }],
		ends: { '2026-12-14 water': { status: 'done' }, '2026-12-14 health': { status: 'done', rollup: '{"done":1,"total":1}' } }
	},
	{
		name: 'a routine is paused on one device, where a habit in it is logged and opened again on the other',
		ops: [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' }, sync, { r: 0, k: 'pause', h: 'morning', from: 0, days: 1 }, { r: 1, k: 'done', h: 'water', ago: 0, level: null }, { r: 0, k: 'pass', hours: 48 }, { r: 1, k: 'undo', h: 'water', ago: 2, clear: false }],
		ends: { '2026-12-14 water': { status: 'done' }, '2026-12-14 morning': { status: 'done', rollup: '{"done":1,"total":1}' } }
	},
	{
		name: 'a routine is skipped on a day it has no plan for, and a habit in it opened again, while the other device gives it one',
		ops: [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' }, { r: 0, k: 'schedule', h: 'morning', to: 'other day' }, sync, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'schedule', h: 'morning', to: 'daily' }, { r: 1, k: 'skip', h: 'morning', ago: 0 }, { r: 1, k: 'undo', h: 'water', ago: 0, clear: true }],
		ends: { '2026-12-15 floss': { status: 'skipped' } }
	},
	{
		name: 'a routine is marked done on a day it has no plan for, once all that was due in it is done and sent',
		ops: [{ r: 0, k: 'schedule', h: 'morning', to: 'other day' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'floss', ago: 0, level: null }, sync, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }],
		ends: { '2026-12-15 morning': { status: 'done', extra: 1, rollup: '{"done":1,"total":1}' } }
	},
	{
		name: 'the same, all before anything is sent',
		ops: [{ r: 0, k: 'schedule', h: 'morning', to: 'other day' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'floss', ago: 0, level: null }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }],
		ends: { '2026-12-15 morning': { status: 'done', extra: 1, rollup: '{"done":1,"total":1}' } }
	},
	{
		name: 'the same, and later that day the routine gets a plan that has it',
		ops: [{ r: 0, k: 'schedule', h: 'morning', to: 'other day' }, sync, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }, { r: 0, k: 'schedule', h: 'morning', to: 'daily' }],
		ends: { '2026-12-15 morning': { status: 'done', extra: 1, rollup: '{"done":1,"total":1}' } }
	},
	{
		name: 'the same, and the other device hears of it the day after',
		ops: [{ r: 0, k: 'schedule', h: 'morning', to: 'other day' }, sync, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }, { r: 0, k: 'publish' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }],
		ends: { '2026-12-15 morning': { status: 'done', extra: 1, rollup: '{"done":1,"total":1}' } }
	},
	{
		name: 'the same, but not all that was due in it is done',
		ops: [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' }, sync, { r: 1, k: 'schedule', h: 'morning', to: 'other day' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'floss', ago: 0, level: null }, { r: 1, k: 'log anyway', h: 'morning', ago: 0 }, { r: 0, k: 'pass', hours: 24 }],
		ends: { '2026-12-15 floss': { status: 'done' }, '2026-12-15 morning': null }
	},
	{
		name: 'the log of a routine is opened on such a day, and the habit in it is done on the other device',
		ops: [{ r: 0, k: 'schedule', h: 'morning', to: 'other day' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'log anyway', h: 'morning', ago: 0 }, sync, { r: 1, k: 'done', h: 'floss', ago: 0, level: null }],
		ends: { '2026-12-15 morning': { status: 'done', extra: 1, rollup: '{"done":1,"total":1}' } }
	},
	{
		name: 'a log left open at the Minimum ends at that level on every device, a day after the other too',
		ops: [{ r: 0, k: 'value', h: 'water', ago: 0, n: 1, mode: 'add' }, sync, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }, { r: 1, k: 'open' }, sync, { r: 1, k: 'value', h: 'water', ago: 0, n: 2, mode: 'add' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }],
		ends: { '2026-12-14 water': { status: 'done', level: 'minimum' }, '2026-12-15 water': { status: 'done', level: 'minimum' } }
	},
	{
		name: 'a log one device ended at the Minimum reaches the Target with what the other had logged by then',
		ops: [{ r: 0, k: 'value', h: 'water', ago: 0, n: 1, mode: 'add' }, sync, { r: 1, k: 'value', h: 'water', ago: 0, n: 2, mode: 'add' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }],
		ends: { '2026-12-14 water': { status: 'done', level: null } }
	},
	{
		name: 'a routine is done on two days, one on each device, and is due twice a week from the next',
		ops: [{ r: 0, k: 'pass', hours: 48 }, { r: 1, k: 'done', h: 'meditate', ago: 2, level: null }, { r: 0, k: 'done', h: 'morning', ago: 1, level: null }, { r: 0, k: 'open' }, { r: 1, k: 'schedule', h: 'morning', to: 'twice a week' }],
		ends: { '2026-12-14 morning': { status: 'done' }, '2026-12-15 morning': { status: 'done' }, 'Today morning': null }
	},
	{
		name: 'a daily routine becomes one for twice a week on a Thursday, and only one device had counted the days before as missed',
		ops: [{ r: 0, k: 'pass', hours: 72 }, { r: 1, k: 'schedule', h: 'morning', to: 'twice a week' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'morning', ago: 2, level: null }, { r: 0, k: 'pass', hours: 72 }],
		ends: { '2026-12-14 morning': { status: 'missed' }, '2026-12-16 morning': { status: 'done' }, '2026-12-20 morning': null }
	},
	{
		name: 'a habit for three times a week becomes a daily one on a Saturday, and the other device had counted the whole week before it knew',
		ops: [{ r: 0, k: 'pass', hours: 120 }, { r: 1, k: 'schedule', h: 'run', to: 'daily' }, { r: 0, k: 'pass', hours: 48 }, { r: 0, k: 'open' }],
		ends: { '2026-12-18 run': null, '2026-12-19 run': { status: 'missed' }, '2026-12-20 run': { status: 'missed' } }
	},
	{
		name: 'a day before the plan became twice a week is logged after that week',
		ops: [{ r: 0, k: 'schedule', h: 'run', to: 'weekend' }, { r: 0, k: 'pass', hours: 72 }, { r: 0, k: 'schedule', h: 'run', to: 'twice a week' }, { r: 0, k: 'pass', hours: 96 }, { r: 1, k: 'pull' }, { r: 0, k: 'open' }, { r: 1, k: 'open' }, { r: 0, k: 'done', h: 'run', ago: 5, level: null }],
		ends: { '2026-12-14 run': { status: 'missed' }, '2026-12-16 run': { status: 'done' }, '2026-12-20 run': null }
	},
	{
		name: 'twice a week a routine was done, and then the habit in it once more, before the other device heard of any of it',
		ops: [{ r: 0, k: 'delete', h: 'meditate' }, { r: 0, k: 'schedule', h: 'morning', to: 'twice a week' }, { r: 0, k: 'schedule', h: 'floss', to: 'daily' }, sync, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }, { r: 0, k: 'done', h: 'floss', ago: 0, level: null }],
		ends: { '2026-12-15 morning': { status: 'done' }, '2026-12-16 morning': { status: 'done' }, 'Today morning': null }
	},
	{
		name: 'a routine is due again two days after it was done, and was done yesterday on one device and today on the other',
		ops: [{ r: 1, k: 'schedule', h: 'morning', to: 'two days after it was done' }, { r: 0, k: 'done', h: 'morning', ago: 0, level: null }, { r: 1, k: 'done', h: 'morning', ago: 1, level: null }],
		ends: { '2026-12-13 morning': { status: 'done' }, 'Today morning': null }
	},
	{
		name: 'a routine gets a rotation on one device, which goes on from a day done late on the other',
		ops: [{ r: 1, k: 'done', h: 'morning', ago: 4, level: null }, { r: 0, k: 'schedule', h: 'morning', to: 'every third day, from the last one done' }, { r: 0, k: 'pass', hours: 24 }],
		ends: { '2026-12-10 morning': { status: 'done' }, '2026-12-14 morning': null }
	},
	{
		name: 'a routine was done before and after its plan became twice a week, and the other device had settled that week by the old plan',
		ops: [{ r: 1, k: 'schedule', h: 'morning', to: 'twice a week' }, { r: 0, k: 'pass', hours: 48 }, { r: 1, k: 'done', h: 'morning', ago: 0, level: null }, { r: 1, k: 'done', h: 'morning', ago: 3, level: null }, { r: 0, k: 'pass', hours: 72 }, { r: 0, k: 'pause', h: null, from: -1, days: 1 }, { r: 1, k: 'pass', hours: 48 }],
		ends: { '2026-12-16 morning': { status: 'done' }, '2026-12-17 morning': null, '2026-12-20 morning': { status: 'missed' } }
	},
	{
		name: 'a routine was skipped, one habit in it taken back, and the day is a miss that counts again as a rotation comes',
		ops: [
			{ r: 1, k: 'skip', h: 'morning', ago: 0 },
			{ r: 1, k: 'undo', h: 'meditate', ago: 0, clear: false },
			{ r: 1, k: 'pass', hours: 24 },
			{ r: 0, k: 'done', h: 'floss', ago: 1, level: 'minimum' },
			{ r: 1, k: 'open' },
			{ r: 0, k: 'schedule', h: 'morning', to: 'every third day, from the last one done' }
		],
		ends: { '2026-12-14 morning': { status: 'missed' } }
	},
	{
		name: 'the week of a routine ends that one device had settled up to its last day, and the habit that follows it misses its days too',
		ops: [{ r: 0, k: 'schedule', h: 'morning', to: 'twice a week' }, { r: 0, k: 'pass', hours: 144 }, { r: 0, k: 'publish' }, { r: 0, k: 'pass', hours: 24 }],
		ends: { '2026-12-19 meditate': { status: 'missed' }, '2026-12-20 meditate': { status: 'missed' } }
	},
	{
		name: 'a routine that ignores days nobody logged is marked done again for yesterday, when a habit that was in it is in the archive',
		ops: [
			{ r: 0, k: 'schedule', h: 'morning', to: 'other day' },
			{ r: 0, k: 'unlogged', h: 'morning', rule: 'ignore' },
			{ r: 0, k: 'archive', h: 'meditate', on: true },
			{ r: 0, k: 'done', h: 'morning', ago: 1, level: null },
			{ r: 0, k: 'sync' },
			{ r: 0, k: 'done', h: 'morning', ago: 1, level: null }
		],
		ends: { '2026-12-13 floss': { status: 'done' }, '2026-12-13 meditate': { status: 'done' }, '2026-12-13 morning': { status: 'done' } }
	},
	{
		name: 'a routine was skipped on a day off, and one habit in it taken back the same day',
		ops: [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' }, { r: 0, k: 'schedule', h: 'morning', to: 'other day' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'skip', h: 'morning', ago: 0 }, { r: 0, k: 'undo', h: 'water', ago: 0, clear: false }, { r: 0, k: 'publish' }, { r: 1, k: 'pass', hours: 24 }],
		ends: { '2026-12-15 floss': { status: 'skipped' }, '2026-12-15 morning': null }
	},
	{
		name: 'the same routine, and one taken back on the other device',
		ops: [{ r: 0, k: 'schedule', h: 'morning', to: 'other day' }, { r: 1, k: 'pass', hours: 24 }, { r: 0, k: 'skip', h: 'morning', ago: 0 }, { r: 0, k: 'sync' }, { r: 1, k: 'undo', h: 'floss', ago: 0, clear: false }, { r: 1, k: 'publish' }, { r: 0, k: 'pass', hours: 24 }],
		ends: { '2026-12-15 floss': { status: 'missed' }, '2026-12-15 morning': null }
	},
	{
		name: 'a routine is done on a day off, which by what another device logged before it was due',
		ops: [{ r: 1, k: 'schedule', h: 'morning', to: 'every third day, from the last one done' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'done', h: 'morning', ago: 3, level: 'minimum' }, { r: 1, k: 'done', h: 'morning', ago: 0, level: 'minimum' }, { r: 1, k: 'pass', hours: 24 }],
		ends: { '2026-12-12 morning': { status: 'done' }, '2026-12-15 morning': { status: 'done' } }
	},
	{
		name: 'a routine is skipped on a day another device paused, and its plan goes on from the last one done',
		size: 3,
		ops: [
			{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' },
			{ r: 2, k: 'skip', h: 'morning', ago: 1 },
			{ r: 1, k: 'archive', h: 'morning', on: true },
			{ r: 0, k: 'pause', h: 'morning', from: -2, days: 2 },
			{ r: 2, k: 'schedule', h: 'morning', to: 'two days after it was done' },
			{ r: 2, k: 'pass', hours: 72 }
		],
		ends: { '2026-12-13 morning': null, '2026-12-16 morning': null }
	},
	{
		name: 'a routine has a note on a day that another device plans, or plans off, by what was done before',
		ops: [
			{ r: 1, k: 'schedule', h: 'morning', to: 'two days after it was done' },
			{ r: 0, k: 'pass', hours: 72 },
			{ r: 0, k: 'done', h: 'morning', ago: 5, level: 'minimum' },
			{ r: 1, k: 'note', h: 'morning', ago: 2, text: 'a' },
			{ r: 1, k: 'done', h: 'morning', ago: 2, level: 'minimum' }
		],
		ends: { '2026-12-15 morning': { status: 'done', rollup: '{"done":2,"total":2}' } }
	},
	{
		name: 'a routine has a note on a day that is off by what another device logged, and is missed on the next',
		ops: [
			{ r: 0, k: 'schedule', h: 'morning', to: 'every third day, from the last one done' },
			{ r: 0, k: 'pass', hours: 48 },
			{ r: 1, k: 'done', h: 'meditate', ago: 2, level: 'minimum' },
			{ r: 0, k: 'note', h: 'morning', ago: 2, text: 'a' },
			{ r: 1, k: 'done', h: 'morning', ago: 4, level: 'minimum' }
		],
		ends: { '2026-12-14 morning': { status: 'due' }, '2026-12-15 morning': { status: 'missed' } }
	},
	{
		name: 'a habit is skipped on a day its routine turns out not to have',
		ops: [
			{ r: 0, k: 'schedule', h: 'morning', to: 'two days after it was done' },
			{ r: 0, k: 'pass', hours: 48 },
			{ r: 1, k: 'done', h: 'meditate', ago: 2, level: 'minimum' },
			{ r: 1, k: 'done', h: 'floss', ago: 4, level: 'minimum' },
			{ r: 0, k: 'skip', h: 'meditate', ago: 1 }
		],
		ends: { '2026-12-15 morning': null, '2026-12-15 meditate': { status: 'skipped' } }
	},
	{
		name: 'a missed day is opened again, in the week of another plan and after a day the app was not opened',
		ops: [
			{ r: 0, k: 'open' },
			{ r: 0, k: 'schedule', h: 'read', to: 'twice a week', applies: 'past' },
			{ r: 1, k: 'schedule', h: 'morning', to: 'twice a week' },
			sync,
			{ r: 0, k: 'pass', hours: 24 },
			{ r: 0, k: 'undo', h: 'read', ago: 3, clear: false }
		],
		ends: { '2026-12-12 read': { status: 'missed' }, '2026-12-13 read': { status: 'missed' }, '2026-12-12 health': { rollup: '{"done":0,"total":2}' } }
	},
	{
		name: 'a routine is done on a past day it has no log for, and a habit that follows it was opened there before',
		ops: [
			{ r: 0, k: 'schedule', h: 'morning', to: 'twice a week' },
			{ r: 0, k: 'pass', hours: 72 },
			{ r: 0, k: 'log anyway', h: 'meditate', ago: 3 },
			{ r: 0, k: 'done', h: 'morning', ago: 3, level: 'minimum' }
		],
		ends: { '2026-12-14 meditate': { status: 'done' }, '2026-12-14 morning': { status: 'done' } }
	},
	{
		name: 'today is planned by the days before it, and not by one that is there for its note alone',
		size: 3,
		ops: [
			{ r: 1, k: 'schedule', h: 'morning', to: 'two days after it was done' },
			{ r: 1, k: 'pass', hours: 48 },
			{ r: 2, k: 'done', h: 'morning', ago: 1, level: 'minimum' },
			{ r: 0, k: 'open' },
			{ r: 2, k: 'note', h: 'morning', ago: 1, text: 'a' },
			{ r: 0, k: 'done', h: 'morning', ago: 3, level: 'minimum' }
		],
		ends: { '2026-12-15 morning': { status: 'due' } }
	},
	{
		name: 'the Minimum stops counting and counts again, before anything is sent',
		ops: [{ r: 0, k: 'value', h: 'water', ago: 3, n: 1, mode: 'set' }, { r: 0, k: 'sync' }, { r: 0, k: 'minimum counts', h: 'water', on: false }, { r: 0, k: 'minimum counts', h: 'water', on: true }],
		ends: { '2026-12-11 water': { status: 'done', finished_at: 1797238860 } }
	},
	{
		name: 'Levels are turned off, and the level a day was settled at goes with them',
		ops: [{ r: 0, k: 'value', h: 'water', ago: 0, n: 1, mode: 'add' }, sync, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }, { r: 0, k: 'levels', on: false }],
		ends: { '2026-12-14 water': { status: 'done', level: null } }
	},
	{
		name: 'and comes back with them, on the other device too',
		ops: [{ r: 0, k: 'value', h: 'water', ago: 0, n: 1, mode: 'add' }, sync, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'open' }, { r: 0, k: 'levels', on: false }, sync, { r: 1, k: 'levels', on: true }],
		ends: { '2026-12-14 water': { status: 'done', level: 'minimum' } }
	},
	{
		name: 'a routine that ignores unlogged days is opened by hand on a day only one habit in it was done',
		ops: [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' }, sync, { r: 1, k: 'done', h: 'water', ago: 2, level: 'minimum' }, { r: 1, k: 'unlogged', h: 'morning', rule: 'ignore' }, { r: 0, k: 'pass', hours: 24 }, { r: 1, k: 'publish' }, { r: 1, k: 'log anyway', h: 'morning', ago: 3 }],
		ends: { '2026-12-12 morning': null, '2026-12-12 water': { status: 'done' } }
	},
	{
		name: 'the log of such a routine is opened first thing the next day, with a habit in it left open the day before',
		ops: [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' }, { r: 0, k: 'skip', h: 'morning', ago: 0 }, { r: 0, k: 'undo', h: 'meditate', ago: 0, clear: false }, { r: 0, k: 'unlogged', h: 'morning', rule: 'ignore' }, { r: 0, k: 'publish' }, { r: 1, k: 'pass', hours: 24 }, { r: 0, k: 'log anyway', h: 'morning', ago: 3 }],
		ends: { '2026-12-14 morning': null, '2026-12-14 meditate': null, '2026-12-14 water': { status: 'skipped' } }
	}
];

/** One day of a routine: how it counts, what was done in it, and whether it was paused. `each`: the other device follows step by step, not at the end. */
export const routineDay = fc
	.record({
		rules: fc.subarray<Act>([{ k: 'unlogged', h: 'morning', rule: 'ignore' }, { k: 'schedule', h: 'morning', to: 'twice a week' }, { k: 'schedule', h: 'floss', to: 'twice a week' }]),
		ago: fc.nat(3),
		did: fc.shuffledSubarray(['morning', 'meditate', 'floss'] as const, { minLength: 1 }).chain((hs) => fc.tuple(...hs.map((h) => fc.constantFrom<'done' | 'skip'>('done', 'skip').map((k) => ({ h, k }))))),
		pause: fc.constantFrom('none', 'before', 'after', 'ended'),
		paused: fc.constantFrom<HabitName | null>('morning', null),
		later: fc.boolean(),
		each: fc.boolean()
	})
	.map(({ rules, ago, did, pause, paused, later, each }) => {
		const rest: Act = { k: 'pause', h: paused, from: -ago, days: 1 };
		const logs = did.map(({ h, k }): Act => (k === 'done' ? { k, h, ago, level: null } : { k, h, ago }));
		const all: Act[] = [...rules, ...(pause === 'before' || pause === 'ended' ? [rest] : []), ...logs, ...(pause === 'after' ? [rest] : []), ...(pause === 'ended' ? [{ k: 'end pause', n: 0 } as const] : [])];
		return [...all.map((a): AppOp => ({ r: 0, ...a })), ...(later ? [{ r: 0, k: 'pass', hours: 24 } as const] : [])].flatMap((op): AppOp[] => (each ? [op, { r: 0, k: 'open' }, sync, { r: 1, k: 'open' }] : [op]));
	});

const own = HABIT_NAMES.filter((h) => h !== 'health');
const on = { h: fc.constantFrom(...own), ago: fc.oneof({ weight: 3, arbitrary: fc.constant(0) }, { weight: 4, arbitrary: fc.nat(7) }) };
const range = { from: fc.integer({ min: -6, max: 2 }), days: fc.integer({ min: 1, max: 6 }) };
export const one = <K extends string, S extends Record<string, fc.Arbitrary<unknown>>>(k: K, more: S) => fc.record({ k: fc.constant(k), ...more });
const acts = [
	{ weight: 10, arbitrary: one('done', { ...on, level: fc.constantFrom(null, null, 'minimum' as const, 'target' as const) }) },
	{ weight: 4, arbitrary: one('skip', on) },
	{ weight: 5, arbitrary: one('undo', { ...on, clear: fc.boolean() }) },
	{ weight: 5, arbitrary: one('value', { h: fc.constant('water' as const), ago: on.ago, n: fc.integer({ min: 0, max: 4 }), mode: fc.constantFrom('add' as const, 'set' as const) }) },
	{ weight: 2, arbitrary: one('note', { ...on, text: fc.constantFrom('', 'a', 'b') }) },
	{ weight: 2, arbitrary: one('log anyway', on) },
	{ weight: 3, arbitrary: one('plus', { by: fc.constantFrom(1 as const, 1 as const, -1 as const) }) },
	{ weight: 6, arbitrary: one('open', {}) },
	{ weight: 2, arbitrary: one('schedule', { h: fc.constantFrom('read' as const, 'run' as const, 'morning' as const, 'floss' as const), to: aPlan, ...reach }) },
	{ weight: 1, arbitrary: one('started', { h: fc.constantFrom('water' as const, 'read' as const, 'run' as const, 'morning' as const, 'floss' as const), ago: fc.nat(12), along: fc.boolean() }) },
	{ weight: 2, arbitrary: one('targets', { min: fc.constantFrom(null, 1, 2), target: fc.integer({ min: 2, max: 4 }) }) },
	{ weight: 1, arbitrary: one('levels', { on: fc.boolean() }) },
	{ weight: 1, arbitrary: one('times', { on: fc.boolean() }) },
	{ weight: 2, arbitrary: one('done at', { ago: on.ago, at: fc.constantFrom('08:00' as const, '20:00' as const, 'any' as const, 'all' as const), level: fc.constantFrom(null, 'minimum' as const) }) },
	{ weight: 1, arbitrary: one('delete', { h: fc.constantFrom('read' as const, 'floss' as const, 'morning' as const, 'meditate' as const, 'health' as const) }) },
	{ weight: 3, arbitrary: one('archive', { h: fc.constantFrom(...HABIT_NAMES), on: fc.boolean() }) },
	{ weight: 2, arbitrary: one('trash', { h: fc.constantFrom(...HABIT_NAMES), on: fc.boolean() }) },
	{ weight: 1, arbitrary: one('minimum counts', { h: fc.constantFrom('water' as const, 'health' as const), on: fc.boolean() }) },
	{ weight: 1, arbitrary: one('unlogged', { h: fc.constantFrom(...own), rule: fc.constantFrom('missed' as const, 'ignore' as const) }) },
	{ weight: 1, arbitrary: one('rule', { h: fc.constantFrom('health' as const, 'morning' as const), target: fc.constantFrom(null, 1), minimum: fc.constantFrom(null, 1) }) },
	{ weight: 2, arbitrary: one('move', { h: fc.constantFrom('water' as const, 'read' as const, 'run' as const, 'lift' as const, 'floss' as const), into: fc.constantFrom(null, 'health' as const, 'morning' as const), applies: fc.constantFrom('today' as const, 'past' as const) }) },
	{ weight: 2, arbitrary: one('pause', { h: fc.constantFrom(null, ...own), ...range }) },
	{ weight: 1, arbitrary: one('change pause', { n: fc.nat(3), ...range }) },
	{ weight: 1, arbitrary: one('end pause', { n: fc.nat(3) }) },
	{ weight: 2, arbitrary: one('back up', {}) },
	{ weight: 2, arbitrary: one('restore', {}) }
];
export const between = [
	{ weight: 9, arbitrary: one('publish', {}) },
	{ weight: 9, arbitrary: one('pull', {}) },
	{ weight: 5, arbitrary: one('deliver', { n: fc.nat(20) }) },
	{ weight: 1, arbitrary: one('newcomer', {}) },
	{ weight: 5, arbitrary: one('pass', { hours: fc.constantFrom(1, 14, 24, 48) }) }
];
/** One step on one of `size` devices, or on one that came later. */
export const appOp = (size: number): fc.Arbitrary<AppOp> => fc.tuple(fc.nat(size), fc.oneof(...acts, ...between)).map(([r, op]) => ({ r, ...op }) as AppOp);
/** The same around a routine: what is in it is logged, taken back and planned anew, on its days and on others. */
export const routineOp = (size: number): fc.Arbitrary<AppOp> => {
	const inIt = { h: fc.constantFrom('morning' as const, 'floss' as const, 'meditate' as const, 'water' as const), ago: fc.constantFrom(0, 0, 0, 1, 1, 2, 3) };
	const op = fc.oneof(
		{ weight: 6, arbitrary: one('done', { ...inIt, level: fc.constantFrom(null, 'minimum' as const) }) },
		{ weight: 5, arbitrary: one('log anyway', { ...inIt, h: fc.constantFrom('morning' as const, 'morning' as const, 'floss' as const, 'water' as const) }) },
		{ weight: 3, arbitrary: one('skip', inIt) },
		{ weight: 6, arbitrary: one('undo', { ...inIt, clear: fc.boolean() }) },
		{ weight: 1, arbitrary: one('note', { ...inIt, text: fc.constantFrom('', 'a') }) },
		{ weight: 5, arbitrary: one('open', {}) },
		{ weight: 2, arbitrary: one('schedule', { h: fc.constantFrom('morning' as const, 'floss' as const), to: aPlan, ...reach }) },
		{ weight: 1, arbitrary: one('unlogged', { h: fc.constantFrom('morning' as const, 'floss' as const), rule: fc.constantFrom('missed' as const, 'ignore' as const) }) },
		{ weight: 1, arbitrary: one('move', { h: fc.constantFrom('water' as const, 'floss' as const), into: fc.constantFrom(null, 'morning' as const), applies: fc.constantFrom('today' as const, 'past' as const) }) },
		{ weight: 1, arbitrary: one('pause', { h: fc.constantFrom(null, 'morning' as const, 'floss' as const), from: fc.integer({ min: -3, max: 1 }), days: fc.integer({ min: 1, max: 3 }) }) },
		{ weight: 1, arbitrary: one('delete', { h: fc.constantFrom('floss' as const, 'meditate' as const) }) },
		{ weight: 1, arbitrary: one('archive', { h: inIt.h, on: fc.boolean() }) },
		{ weight: 1, arbitrary: one('back up', {}) },
		{ weight: 1, arbitrary: one('restore', {}) },
		{ weight: 7, arbitrary: one('publish', {}) },
		{ weight: 7, arbitrary: one('pull', {}) },
		{ weight: 3, arbitrary: one('sync', {}) },
		{ weight: 5, arbitrary: one('pass', { hours: fc.constantFrom(1, 24, 24, 48) }) }
	);
	return fc.tuple(fc.nat(size - 1), op).map(([r, op]) => ({ r, ...op }) as AppOp);
};

/**
 * Plans that change in the middle of a week, with days logged late and weeks gone by before a device hears of it: which
 * days were missed follows from the plan each had, and from the one the week ended with.
 */
export const planOp = (size: number): fc.Arbitrary<AppOp> => {
	const planned = fc.constantFrom('run' as const, 'read' as const, 'morning' as const, 'floss' as const);
	const inIt = { h: planned, ago: fc.constantFrom(0, 0, 1, 1, 2, 3, 4, 5, 6) };
	const op = fc.oneof(
		{ weight: 6, arbitrary: one('done', { ...inIt, level: fc.constantFrom(null, 'minimum' as const) }) },
		{ weight: 2, arbitrary: one('log anyway', inIt) },
		{ weight: 2, arbitrary: one('skip', inIt) },
		{ weight: 4, arbitrary: one('undo', { ...inIt, clear: fc.boolean() }) },
		{ weight: 1, arbitrary: one('note', { ...inIt, text: fc.constantFrom('', 'a') }) },
		{ weight: 7, arbitrary: one('schedule', { h: planned, to: fc.oneof(fc.constant('twice a week' as const), aPlan), ...reach }) },
		{ weight: 1, arbitrary: one('started', { h: planned, ago: fc.nat(12), along: fc.boolean() }) },
		{ weight: 1, arbitrary: one('unlogged', { h: planned, rule: fc.constantFrom('missed' as const, 'ignore' as const) }) },
		{ weight: 1, arbitrary: one('pause', { h: fc.constantFrom(null, 'run' as const, 'morning' as const), from: fc.integer({ min: -3, max: 1 }), days: fc.integer({ min: 1, max: 3 }) }) },
		{ weight: 3, arbitrary: one('open', {}) },
		{ weight: 3, arbitrary: one('publish', {}) },
		{ weight: 3, arbitrary: one('pull', {}) },
		{ weight: 2, arbitrary: one('sync', {}) },
		{ weight: 8, arbitrary: one('pass', { hours: fc.constantFrom(24, 24, 48, 72) }) }
	);
	return fc.tuple(fc.nat(size - 1), op).map(([r, op]) => ({ r, ...op }) as AppOp);
};

/** A routine whose plan goes by what was done before: its past days are logged and noted here and there, so each device has it due on others. */
export const pastOp = (size: number): fc.Arbitrary<AppOp> => {
	const h = fc.constantFrom('morning' as const, 'morning' as const, 'floss' as const, 'meditate' as const);
	const ago = fc.integer({ min: 1, max: 5 });
	const plans = fc.constantFrom('two days after it was done' as const, 'every third day, from the last one done' as const, 'twice a week' as const, 'ten times a month' as const);
	const op = fc.oneof(
		{ weight: 8, arbitrary: one('done', { h, ago, level: fc.constant('minimum' as const) }) },
		{ weight: 5, arbitrary: one('note', { h: fc.constant('morning' as const), ago, text: fc.constantFrom('a', 'a', 'a', '') }) },
		{ weight: 1, arbitrary: one('note', { h, ago, text: fc.constant('a') }) },
		{ weight: 2, arbitrary: one('skip', { h, ago }) },
		{ weight: 2, arbitrary: one('undo', { h, ago, clear: fc.boolean() }) },
		{ weight: 1, arbitrary: one('schedule', { h: fc.constant('morning' as const), to: plans, applies: fc.constantFrom(undefined, 'past' as const) }) },
		{ weight: 1, arbitrary: one('open', {}) },
		{ weight: 1, arbitrary: one('publish', {}) },
		{ weight: 1, arbitrary: one('pull', {}) }
	);
	return fc.tuple(fc.nat(size - 1), op).map(([r, op]) => ({ r, ...op }) as AppOp);
};

/** A routine that has no day where not enough was done in it, opened by hand on past days all the same: what follows it wasn't done there. */
export const openedOp = (size: number): fc.Arbitrary<AppOp> => {
	const inIt = { h: fc.constantFrom('water' as const, 'water' as const, 'floss' as const, 'meditate' as const), ago: fc.constantFrom(0, 0, 1, 1, 2, 2, 3, 4) };
	const ofIt = { ...inIt, h: fc.constant('morning' as const) };
	const op = fc.oneof(
		{ weight: 6, arbitrary: one('done', { ...inIt, level: fc.constant('minimum' as const) }) },
		{ weight: 5, arbitrary: one('log anyway', ofIt) },
		{ weight: 1, arbitrary: one('done', { ...ofIt, level: fc.constant('minimum' as const) }) },
		{ weight: 1, arbitrary: one('note', { ...ofIt, text: fc.constantFrom('a', '') }) },
		{ weight: 1, arbitrary: one('skip', inIt) },
		{ weight: 2, arbitrary: one('undo', { ...inIt, clear: fc.boolean() }) },
		{ weight: 1, arbitrary: one('archive', { h: fc.constantFrom('floss' as const, 'meditate' as const), on: fc.boolean() }) },
		{ weight: 1, arbitrary: one('unlogged', { h: fc.constant('floss' as const), rule: fc.constantFrom('missed' as const, 'ignore' as const) }) },
		{ weight: 1, arbitrary: one('schedule', { h: fc.constant('morning' as const), to: fc.constantFrom('twice a week' as const, 'ten times a month' as const, 'every third day, from the last one done' as const), ...reach }) },
		{ weight: 1, arbitrary: one('pause', { h: fc.constantFrom(null, 'morning' as const, 'floss' as const), from: fc.integer({ min: -3, max: 1 }), days: fc.integer({ min: 1, max: 3 }) }) },
		{ weight: 2, arbitrary: one('open', {}) },
		{ weight: 3, arbitrary: one('publish', {}) },
		{ weight: 3, arbitrary: one('pull', {}) },
		{ weight: 2, arbitrary: one('pass', { hours: fc.constantFrom(24, 48) }) }
	);
	return fc.tuple(fc.nat(size - 1), op).map(([r, op]) => ({ r, ...op }) as AppOp);
};

/** What habits are set to changes, and often back again before anyone hears of it, with logs on the days that counts for. */
export const settingOp = (size: number): fc.Arbitrary<AppOp[]> => {
	const h = fc.constantFrom('water' as const, 'water' as const, 'morning' as const, 'floss' as const, 'read' as const);
	const ago = fc.constantFrom(0, 1, 2, 3);
	const day = fc.oneof(
		{ weight: 6, arbitrary: one('value', { h: fc.constant('water' as const), ago, n: fc.integer({ min: 0, max: 4 }), mode: fc.constantFrom('add' as const, 'set' as const) }) },
		{ weight: 4, arbitrary: one('done', { h, ago, level: fc.constantFrom(null, 'minimum' as const) }) },
		{ weight: 2, arbitrary: one('skip', { h, ago }) },
		{ weight: 3, arbitrary: one('undo', { h, ago, clear: fc.boolean() }) },
		{ weight: 3, arbitrary: one('open', {}) },
		{ weight: 3, arbitrary: one('publish', {}) },
		{ weight: 3, arbitrary: one('pull', {}) },
		{ weight: 3, arbitrary: one('sync', {}) },
		{ weight: 4, arbitrary: one('pass', { hours: fc.constantFrom(1, 24, 24, 48) }) }
	).map((op) => [op]);
	const onOff = fc.boolean().map((first) => [first, !first]);
	const change = fc.oneof(
		fc.tuple(fc.constantFrom('water' as const, 'health' as const), onOff).map(([h, by]) => by.map((on) => ({ k: 'minimum counts', h, on }) as const)),
		onOff.map((by) => by.map((on) => ({ k: 'levels', on }) as const)),
		onOff.map((by) => by.map((on) => ({ k: 'times', on }) as const)),
		fc.tuple(h, onOff).map(([h, by]) => by.map((on) => ({ k: 'archive', h, on }) as const)),
		fc.tuple(h, onOff).map(([h, by]) => by.map((on) => ({ k: 'trash', h, on }) as const)),
		fc.tuple(h, onOff).map(([h, by]) => by.map((on) => ({ k: 'unlogged', h, rule: on ? 'missed' : 'ignore' }) as const)),
		fc.array(fc.record({ k: fc.constant('targets' as const), min: fc.constantFrom(null, 1, 2), target: fc.integer({ min: 2, max: 4 }) }), { minLength: 2, maxLength: 2 }),
		fc.array(fc.record({ k: fc.constant('rule' as const), h: fc.constantFrom('health' as const, 'morning' as const), target: fc.constantFrom(null, 1), minimum: fc.constantFrom(null, 1) }), { minLength: 2, maxLength: 2 }),
		fc.tuple(fc.constantFrom('water' as const, 'floss' as const), fc.constantFrom('today' as const, 'past' as const), fc.shuffledSubarray([null, 'health' as const, 'morning' as const], { minLength: 2 })).map(([h, applies, to]) => to.map((into) => ({ k: 'move', h, into, applies }) as const))
	);
	// All of it, or only the first step.
	const some = fc.tuple(change, fc.boolean()).map(([steps, all]) => (all ? steps : steps.slice(0, 1)) as Act[]);
	return fc.tuple(fc.nat(size - 1), fc.oneof({ weight: 3, arbitrary: day }, { weight: 1, arbitrary: some })).map(([r, ops]) => ops.map((op) => ({ r, ...op }) as AppOp));
};

/**
 * The same without a second device, less what the app itself settles by the order it happened in, and sync by what is
 * there: a routine that ignores the days nobody logged has a day in the app only where Today was open then; one that is
 * paused has a day something in it was done on only where that came before the pause; a routine marked Done while
 * nothing in it was due (what follows it is archived) is open again once something in it is, and stays so when that
 * leaves; a routine that counts as skipped because all in it is keeps that day when its schedule moves off it; one that
 * starts later keeps the days before on which something in it was done or skipped; a routine in the archive counts days
 * for what still follows it, and keeps them when the last of those is deleted.
 */
const solo = (op: fc.Arbitrary<object>) =>
	op
		.map((op) => ({ r: 0, ...op }) as AppOp)
		.filter((op) => !((op.k === 'unlogged' || op.k === 'schedule' || op.k === 'started') && op.h === 'morning') && !((op.k === 'archive' || op.k === 'trash' || op.k === 'delete') && op.h === 'meditate') && !(op.k === 'pause' && (op.h === null || op.h === 'morning')));
export const soloOp = solo(fc.oneof(...acts, between.at(-1)!));

/** Habits that go to the archive and back, are changed while they are there, and have days with a note and without. */
const shelved = { h: fc.constantFrom('water' as const, 'water' as const, 'read' as const, 'run' as const, 'floss' as const) };
const shelvedDay = { ...shelved, ago: fc.constantFrom(0, 0, 1, 1, 2, 3) };
export const shelvedOp = solo(
	fc.oneof(
		{ weight: 6, arbitrary: one('archive', { ...shelved, on: fc.constantFrom(true, true, false) }) },
		{ weight: 1, arbitrary: one('archive', { h: fc.constantFrom('morning' as const, 'health' as const), on: fc.boolean() }) },
		{ weight: 1, arbitrary: one('trash', { ...shelved, on: fc.boolean() }) },
		{ weight: 4, arbitrary: one('unlogged', { ...shelved, rule: fc.constantFrom('missed' as const, 'ignore' as const) }) },
		{ weight: 3, arbitrary: one('schedule', { h: fc.constantFrom('read' as const, 'run' as const, 'floss' as const), to: aPlan, ...reach }) },
		{ weight: 2, arbitrary: one('started', { ...shelved, ago: fc.nat(9), along: fc.boolean() }) },
		{ weight: 2, arbitrary: one('move', { ...shelved, into: fc.constantFrom(null, 'health' as const, 'morning' as const), applies: fc.constantFrom('today' as const, 'past' as const) }) },
		{ weight: 1, arbitrary: one('minimum counts', { h: fc.constant('water' as const), on: fc.boolean() }) },
		{ weight: 3, arbitrary: one('pause', { ...shelved, from: fc.integer({ min: -3, max: 1 }), days: fc.integer({ min: 1, max: 3 }) }) },
		{ weight: 1, arbitrary: one('change pause', { n: fc.nat(2), from: fc.integer({ min: -3, max: 1 }), days: fc.integer({ min: 1, max: 3 }) }) },
		{ weight: 2, arbitrary: one('end pause', { n: fc.nat(2) }) },
		{ weight: 5, arbitrary: one('note', { ...shelvedDay, text: fc.constantFrom('a', 'a', '') }) },
		{ weight: 3, arbitrary: one('done', { ...shelvedDay, level: fc.constantFrom(null, 'minimum' as const) }) },
		{ weight: 2, arbitrary: one('value', { h: fc.constant('water' as const), ago: shelvedDay.ago, n: fc.integer({ min: 0, max: 4 }), mode: fc.constantFrom('add' as const, 'set' as const) }) },
		{ weight: 2, arbitrary: one('skip', shelvedDay) },
		{ weight: 2, arbitrary: one('undo', { ...shelvedDay, clear: fc.boolean() }) },
		{ weight: 2, arbitrary: one('open', {}) },
		{ weight: 5, arbitrary: one('pass', { hours: fc.constantFrom(24, 24, 48) }) }
	)
);

/** Opening Today, as its page does. */
export const open = (a: AppCopy) =>
	a.as(() => {
		const today = a.today();
		settleAll(ACCOUNT, today);
		return loadToday(ACCOUNT, today);
	});

/** The last backup made on each device. */
const backups = new WeakMap<AppCopy, ExportFile>();

const slotsMade = new WeakMap<AppCopy, number>();
/** An id nobody else gives, and the same when a history is played again. */
function newSlot(a: AppCopy) {
	const n = (slotsMade.get(a) ?? 0) + 1;
	slotsMade.set(a, n);
	return `00000000-0000-4000-9000-${String(a.i * 1000 + n).padStart(12, '0')}`;
}

export function act(a: AppCopy, op: Act) {
	const today = a.today();
	const day = (d: number) => addDays(today, -d);
	const id = (h: HabitName) => a.world.habits[h];
	const edit = (h: HabitName, change: (f: NonNullable<ReturnType<typeof getHabitForm>>) => object, applies?: 'past') => {
		const f = getHabitForm(ACCOUNT, id(h));
		if (!f) return;
		saveHabit(ACCOUNT, id(h), { ...f, ...change(f) }, today, { scheduleApplies: applies });
	};
	const pauses = () => db.select().from(pause).orderBy(asc(pause.start), asc(pause.id)).all();
	const run = () => {
		switch (op.k) {
			case 'done':
				return logDone(a.actor, { habit: id(op.h), date: day(op.ago), level: op.level, extra: true });
			case 'skip':
				return logSkip(a.actor, { habit: id(op.h), date: day(op.ago), extra: true });
			case 'undo':
				return logUndo(a.actor, { habit: id(op.h), date: day(op.ago), clear: op.clear });
			case 'value':
				return logValue(a.actor, { habit: id(op.h), date: day(op.ago), value: op.n, mode: op.mode, extra: true });
			case 'note':
				return writeLogNote(a.actor, { habit: id(op.h), date: day(op.ago), text: op.text, extra: true });
			case 'log anyway': {
				const occ = occurrenceFor(a.actor, buildDay(a.actor, id(op.h), day(op.ago)), { extra: true });
				// Its log, as it opens.
				return isRoutine(occ.habitId, occ.date) && syncTree(ACCOUNT, today);
			}
			case 'plus': {
				const occ = db.select().from(occurrence).where(and(eq(occurrence.habitId, id('water')), eq(occurrence.date, today))).get();
				return occ && plusOcc(a.actor, occ, op.by);
			}
			case 'open':
				return open(a);
			case 'back up':
				return backups.set(a, JSON.parse(JSON.stringify(exportJson(a.actor))));
			case 'restore':
				return backups.has(a) && importReplace(a.actor, backups.get(a));
			case 'schedule':
				return edit(op.h, () => ({ schedule: PLANS[op.to](db.select({ id: variant.id }).from(variant).where(eq(variant.habitId, id(op.h))).orderBy(asc(variant.sortOrder)).get()!.id, today) }), op.applies);
			case 'started':
				return edit(op.h, (f) => ({ startDate: day(op.ago), schedule: op.along && f.schedule ? scheduleStartBy(f.schedule as Schedule, day(op.ago)) : f.schedule }));
			case 'targets':
				return edit('water', (f) => ({ variants: f.variants.map((v) => ({ ...v, slots: v.slots.map((s) => ({ ...s, targets: { [a.world.glasses]: op.target }, minTargets: op.min === null ? {} : { [a.world.glasses]: op.min } })) })) }));
			case 'done at':
				return logDone(a.actor, { habit: id('water'), date: day(op.ago), level: op.level, time: op.at, extra: true });
			case 'times':
				// Twice a day: at 8 in the morning, and in the evening in a Slot of its own. Or once again.
				return edit('water', (f) => ({
					variants: f.variants.map((v) => {
						const [first] = v.slots;
						return { ...v, slots: op.on ? [{ ...first, time: '08:00' }, v.slots[1] ?? { ...first, id: newSlot(a), time: '20:00' }] : [{ ...first, time: null }] };
					})
				}));
			case 'levels':
				return edit('water', (f) => ({ levels: { ...f.levels, enabled: op.on } }));
			case 'delete':
				return deleteHabit(ACCOUNT, id(op.h));
			case 'archive':
				return op.on ? archiveHabit(ACCOUNT, id(op.h), today) : unarchiveHabit(ACCOUNT, id(op.h), today);
			case 'trash':
				return op.on ? trash(ACCOUNT, 'habit', id(op.h), today) : untrash(ACCOUNT, 'habit', id(op.h), false, today);
			case 'minimum counts':
				return edit(op.h, () => ({ minimumCounts: op.on }));
			case 'unlogged':
				return edit(op.h, () => ({ unlogged: op.rule }));
			case 'rule':
				return edit(op.h, (f) => ({ schedule: op.h === 'health' ? { kind: 'group', target: op.target, minimum: op.minimum } : { ...f.schedule, rollup: { target: op.target, minimum: op.minimum } } }));
			case 'move':
				return moveHabit(ACCOUNT, id(op.h), op.into && id(op.into), today, op.applies);
			case 'pause':
				// A page only offers the habits there are.
				if (op.h && !getHabitForm(ACCOUNT, id(op.h))) return;
				return addPause(ACCOUNT, op.h && id(op.h), addDays(today, op.from), addDays(today, op.from + op.days), null, today);
			case 'change pause': {
				const p = pauses()[op.n];
				return p && changePause(ACCOUNT, p.id, addDays(today, op.from), addDays(today, op.from + op.days), null, today);
			}
			case 'end pause': {
				const p = pauses()[op.n];
				return p && removePause(ACCOUNT, p.id, today);
			}
		}
	};
	a.as(() => {
		try {
			run();
		} catch (e) {
			// The app says no to some of these, as it would to a person. But never halfway: a log an action found, or made,
			// is there until it is through.
			if (!(e instanceof ActionError || e instanceof PastEditError) || e.message === GONE) throw e;
		}
	});
}
