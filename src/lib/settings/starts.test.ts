// What Settings offers to start from: ready parts that fit, a part put back, past days as typed, measures to begin
// with, what a pack brings and which of it you have, the lines a new habit can start with, and an icon cut whole.
import { describe, expect, it } from 'vitest';
import { packById } from '#lib/packs.ts';
import { LINES_FOR } from '#lib/detail/sections.ts';
import { AREA_ICON_MAX, AREA_NAME_MAX, areaFailure, areaNameProblem, areaRetry, iconFits } from './areas';
import { customPast, iconFit, inDayOrder, measureStarts, newLineChoices, packContents, PART_PRESETS, partBack, partPresets, partRows, readDays, withPart } from './starts';

const part = (name: string, start: string, end: string) => ({ name, start, end });

describe('parts of the day', () => {
	it('offers the ready parts no part has the name or the minutes of', () => {
		expect(partPresets([]).map((p) => p.name)).toEqual(PART_PRESETS.map((p) => p.name));
		expect(partPresets([part('morning', '05:00', '06:00')]).map((p) => p.name)).not.toContain('Morning');
		expect(partPresets([part('Early', '07:00', '12:00')]).map((p) => p.name)).toEqual(['Afternoon', 'Evening', 'Night']);
	});
	it('puts a new part in the order of the day', () => {
		expect(withPart([part('Evening', '18:00', '22:00')], part('Morning', '06:00', '10:00')).map((p) => p.name)).toEqual(['Morning', 'Evening']);
	});
	it('keeps the parts in the order of the day, counted from when it starts', () => {
		const late = part('Late', '02:00', '04:00');
		const morning = part('Morning', '06:00', '10:00');
		const evening = part('Evening', '18:00', '22:00');
		expect(inDayOrder([evening, late, morning]).map((p) => p.name)).toEqual(['Late', 'Morning', 'Evening']);
		expect(inDayOrder([evening, late, morning], '04:00').map((p) => p.name)).toEqual(['Morning', 'Evening', 'Late']);
		expect(withPart([morning, evening], late, '04:00').map((p) => p.name)).toEqual(['Morning', 'Evening', 'Late']);
		// The same parts in another order are the same objects, so a page can tell which moved.
		const order = [morning, evening];
		expect(inDayOrder(order)).not.toBe(order);
		expect(inDayOrder(order)[0]).toBe(morning);
	});
	it('keeps each part on its own row when a save puts it in another place, also after a rename', () => {
		let made = 0;
		const fresh = () => ++made;
		const rows = partRows([part('Morning', '06:00', '10:00'), part('Evening', '18:00', '22:00')], null, [], fresh);
		expect(rows.map((r) => [r.name, r.key])).toEqual([['Morning', 1], ['Evening', 2]]);
		// Morning starts at 23:00 now and is saved: it comes back after Evening, with its own key.
		const typed = rows.map((r) => (r.name === 'Morning' ? { ...r, start: '23:00', end: '23:30' } : r));
		const saved = partRows([part('Evening', '18:00', '22:00'), part('Morning', '23:00', '23:30')], null, typed, fresh);
		expect(saved.map((r) => [r.name, r.key])).toEqual([['Evening', 2], ['Morning', 1]]);
		// Renamed, it keeps its key by the name it was saved under; a part new to the list gets a new one.
		const renamed = saved.map((r) => (r.key === 1 ? { ...r, name: 'Late ' } : r));
		const back = partRows([part('Early', '04:00', '05:00'), part('Evening', '18:00', '22:00'), part('Late', '23:00', '23:30')], null, renamed, fresh);
		expect(back.map((r) => [r.name, r.key, r.was])).toEqual([['Early', 3, 'Early'], ['Evening', 2, 'Evening'], ['Late', 1, 'Late']]);
		// A later day start puts them in its order, each still on its row.
		expect(partRows(back, '05:00', back, fresh).map((r) => r.key)).toEqual([2, 1, 3]);
	});
	it('puts a part back at its ready times, or the first two free hours', () => {
		expect(partBack([], 'Evening')).toEqual(part('Evening', '18:00', '22:00'));
		expect(partBack([part('Work', '17:00', '23:00')], 'Evening')).toEqual(part('Evening', '06:00', '08:00'));
		expect(partBack([part('All', '00:00', '23:59')], 'Gone')).toBeNull();
	});
});

describe('logging past days', () => {
	it('knows a number that is none of the choices', () => {
		expect(customPast(14)).toBe(true);
		expect([7, 0, 1, 30, null].map(customPast)).toEqual([false, false, false, false, false]);
	});
	it('reads days back as a whole number from 1 to 3650', () => {
		expect(readDays(' 14 ')).toBe(14);
		expect(['0', '2.5', 'x', '', '3651'].map(readDays)).toEqual([null, null, null, null, null]);
	});
});

describe('measures to start from', () => {
	it('puts first those whose fields a Task has, and leaves out what you have', () => {
		const starts = measureStarts([], ['Pages', 'Minutes']);
		expect(starts.slice(0, 2).map((m) => m.name)).toEqual(['Pages per minute', 'Total minutes']);
		expect(starts.map((m) => m.name)).toContain('Volume');
		const without = measureStarts([{ id: 'volume', name: 'Volume' }, { id: 'x', name: 'total minutes' }], []);
		expect(without.map((m) => m.name)).not.toContain('Volume');
		expect(without.map((m) => m.name)).not.toContain('Total minutes');
		expect(without.every((m) => !('id' in m))).toBe(true);
	});
});

describe('what a pack brings', () => {
	const gym = packById('gym')!;
	const none = { units: [], groupings: [], measures: [], taskTypes: [] };
	it('lists each part, with members and fields', () => {
		const parts = packContents(gym, none);
		expect(parts.map((p) => p.label)).toEqual(['Units', 'Groupings', 'Measures', 'Task types', 'Stats boards']);
		expect(parts[1].items[0]).toMatchObject({ name: 'Muscle groups', have: 'new' });
		expect(parts[1].items[0].detail).toContain('chest');
		expect(parts[3].items.map((t) => t.name)).toEqual(['Strength', 'Bodyweight']);
	});
	it('says what you have already: yours is kept, a kind gets the units it lacks', () => {
		const parts = packContents(gym, { units: [{ id: 'weight', name: 'Weight' }], groupings: [{ name: 'muscle groups' }], measures: [{ id: 'volume', name: 'Volume' }], taskTypes: [{ key: 'strength', name: 'Strength' }] });
		expect(parts[0].items[0].have).toBe('adds');
		expect(parts[1].items[0].have).toBe('yours');
		expect(parts[2].items.find((m) => m.name === 'Volume')!.have).toBe('yours');
		expect(parts[3].items.map((t) => t.have)).toEqual(['yours', 'new']);
	});
	it('leaves out the parts a pack has none of', () => {
		expect(packContents(packById('reading')!, none).map((p) => p.label)).toEqual(['Task types', 'Stats boards']);
	});
});

describe('new habits', () => {
	it('offers the lines of the kind, without those of a feature that is off', () => {
		expect(newLineChoices(LINES_FOR.build, [])).toEqual([...LINES_FOR.build]);
		const off = newLineChoices(LINES_FOR.build, ['levels', 'rewards']);
		for (const id of ['levels', 'treat', 'reward']) expect(off).not.toContain(id);
		expect(off).toContain('notes');
	});
});

describe('Areas', () => {
	it('keeps one symbol or two letters, each whole, counted as they show', () => {
		expect(iconFit(' Hm ')).toBe('Hm');
		expect(iconFit('Home')).toBe('Ho');
		expect(iconFit('★'.repeat(20))).toBe('★★');
		const family = '👨‍👩‍👧';
		expect(iconFit(family)).toBe(family);
		expect(iconFit(`A${family}B`)).toBe(`A${family}`);
		expect(iconFit(`A${family}`, 1)).toBe('A');
		// A family of four with skin tones is one symbol of 19 code units: kept whole, never cut to nothing.
		const toned = '👨🏻‍👩🏻‍👧🏻‍👦🏻';
		expect(toned.length).toBe(19);
		expect(iconFit(toned, AREA_ICON_MAX)).toBe(toned);
		expect(iconFit(`${toned}${toned}x`)).toBe(`${toned}${toned}`);
		expect(iconFits(toned)).toBe(true);
		expect(iconFits(`${toned}${toned}`)).toBe(true);
		expect(iconFits('abc')).toBe(false);
	});
	it('says a long name is long, before it is sent, and never asks whether you are online', () => {
		expect(areaNameProblem('Home')).toBe('');
		expect(areaNameProblem('  ')).toMatch(/needs a name/);
		const long = 'x'.repeat(AREA_NAME_MAX + 1);
		expect(areaNameProblem(long)).toContain(`${AREA_NAME_MAX} characters at most, and that one has ${AREA_NAME_MAX + 1}`);
		for (const s of [null, 400, 401, 404, 429, 500]) expect(areaFailure(s)).not.toMatch(/online/i);
		expect(areaFailure(null)).toMatch(/can’t be reached/);
		expect(areaFailure(404)).toMatch(/gone/);
		expect(areaFailure(400)).toMatch(/1 to 40 characters/);
		// Only a change the server can't take blames what was typed.
		for (const s of [401, 429, 500]) expect(areaFailure(s)).not.toMatch(/characters|#rrggbb/);
		expect(areaFailure(401)).toMatch(/signed out/);
		expect([null, 429, 500, 503].every(areaRetry)).toBe(true);
		expect([400, 401, 404].some(areaRetry)).toBe(false);
	});
});
