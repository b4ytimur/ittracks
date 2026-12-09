// Today's logging controls as they draw: Log (or Done) on a habit that isn't due, today too, with its Variants behind
// ⋯; a tracker's Log; a plain habit's note way; Resisted with its ⋯ (a slip, a craving earlier, the day's list).
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { habitStats } from '#lib/engine/stats.ts';
import { fromTemplate, viewState } from '#lib/views.ts';
import Page from './+page.svelte';

const item = (id: string, name: string, more: Record<string, unknown> = {}) => ({
	habitId: id,
	name,
	occurrence: { id: `o-${id}`, status: 'due', variantName: null, slotCount: 0, level: null },
	streak: '',
	atRisk: false,
	earlyVariant: null,
	multiVariant: false,
	cue: { time: null, place: null, after: null, range: null },
	afterHabitId: null,
	upNext: false,
	levels: null,
	quickDone: false,
	identities: [],
	reframe: null,
	bundle: null,
	reward: null,
	progression: null,
	inProgress: false,
	countsAlready: false,
	startedEarly: false,
	perWeek: null,
	canRepeat: false,
	areaId: null,
	pausedUntil: null,
	stats: habitStats([], '2026-11-27'),
	last: null,
	progress: null,
	parentId: null,
	group: null,
	...more
});
const breaking = (id: string, name: string) => ({
	habitId: id,
	name,
	startDate: '2026-11-01',
	days: 3,
	longest: 5,
	slippedToday: 1,
	ifThen: null,
	triggers: [],
	places: [],
	top: [],
	resistedThisWeek: 0,
	identities: [],
	reframe: null,
	cost: null,
	limit: null,
	areaId: null
});
const html = (data: Record<string, unknown>) =>
	(render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(Page, {
		props: {
			data: {
				today: '2026-11-27',
				now: '2026-11-27',
				past: false,
				window: 'ok',
				pastDays: 30,
				build: [],
				later: [],
				tracking: [],
				resting: [],
				paused: [],
				breaking: [],
				headlines: {},
				canBackfill: false,
				unlogged: [],
				finished: null,
				prep: [],
				askDay: false,
				packs: [],
				habitCount: 3,
				hints: ['*'],
				flash: null,
				views: { ...fromTemplate('standard'), defaults: { today: viewState.parse({}) } },
				ranges: [],
				areas: [],
				dayNote: null,
				...data
			},
			form: null
		}
	}).body.replace(/<!--.*?-->/g, '');

describe('Today: logging what has no log yet', () => {
	it('gives a habit that isn’t due today a Log, its Variants behind ⋯, and Done anyway for one with nothing to fill in', () => {
		const b = html({
			build: [item('h0', 'Read')],
			resting: [item('h1', 'Practise', { occurrence: null, multiVariant: true }), item('h2', 'Tidy a shelf', { occurrence: null })],
			variants: { h1: [{ id: 'v1', name: 'Scales', slotted: true }, { id: 'v2', name: 'Pieces', slotted: true }, { id: 'v3', name: 'Ear training', slotted: false }] },
			plain: ['h2']
		});
		expect(b).toContain('aria-label="Log: Practise"');
		expect(b).toContain('Log: Pieces');
		// A Variant with nothing to fill in is logged at once.
		expect(b).toContain('Done: Ear training');
		expect(b).toContain('aria-label="Done anyway: Tidy a shelf"');
	});
	it('offers a past day’s missed row as another Variant by what that one holds, and none once its log holds anything', () => {
		const missed = item('h1', 'Practise', { occurrence: { id: 'o-h1', status: 'missed', variantName: 'Ear training', slotCount: 0, level: null }, multiVariant: true });
		const day = {
			today: '2026-11-25',
			past: true,
			build: [missed],
			variants: { h1: [{ id: 'v1', name: 'Scales', slotted: true }, { id: 'v2', name: 'Rest', slotted: false }, { id: 'v3', name: 'Ear training', slotted: false }] }
		};
		const b = html(day);
		expect(b).toContain('Log Scales…');
		expect(b).toContain('Done as Rest');
		expect(b).not.toContain('Done as Ear training');
		const kept = html({ ...day, logged: ['o-h1'] });
		expect(kept).not.toContain('Log Scales…');
		expect(kept).not.toContain('Done as Rest');
	});
	it('opens a tracker’s log from Today, and offers a plain habit’s note in its ⋯', () => {
		const b = html({ build: [item('h0', 'Read')], tracking: [item('t1', 'Mood', { occurrence: null })] });
		expect(b).toContain('aria-label="Log: Mood"');
		expect(b).not.toContain('href="/q/t1"');
		expect(b).toContain('Add a note…');
	});
	it('keeps Resisted with a ⋯ that logs a slip, a craving resisted earlier, and lists the day', () => {
		const b = html({
			build: [item('h0', 'Read')],
			breaking: [breaking('b1', 'Snooze')],
			breakDays: { b1: { slips: [{ id: 's1', time: '06:50', count: 1, place: null, feeling: null, feelingName: null, withWhom: null, notes: null }], cravings: [], with: [] } }
		});
		expect(b).toContain('aria-label="Resisted: Snooze"');
		expect(b).toContain('Log a slip…');
		expect(b).toContain('Resisted earlier…');
		expect(b).toContain('Slips today…');
	});
	it('offers the day note while it is off', () => {
		expect(html({ build: [item('h0', 'Read')], dayNoteOff: true })).toContain('Add a day note');
	});
});
