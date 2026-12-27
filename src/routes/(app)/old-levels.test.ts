// The note Today shows once after an update corrected old logs: how many, the way back, and OK.
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

vi.mock('$app/state', () => ({ page: { data: {} } }));
const { default: OldLevels } = await import('./OldLevels.svelte');

const log = (id: string, date: string) => ({ id, date });
const drawn = (habits: unknown[]) => render(OldLevels, { props: { habits: habits as never, today: '2026-12-27' } }).body.replace(/<!--.*?-->/g, '');

describe('the note about corrected old logs', () => {
	it('counts the logs of every habit, and offers the list, the way back and OK', () => {
		const out = drawn([{ habitId: 'a', name: 'Water', logs: [log('1', '2026-12-12'), log('2', '2026-12-19')] }, { habitId: 'b', name: 'Run', logs: [log('3', '2026-12-13')] }]);
		expect(out).toContain('3 old logs said Target but reached only the Minimum. They now say Minimum');
		for (const word of ['Which ones', 'Put them back', 'OK']) expect(out).toContain(word);
	});
	it('one log is said as one', () => {
		expect(drawn([{ habitId: 'a', name: 'Water', logs: [log('1', '2026-12-12')] }])).toContain('1 old log said Target but reached only the Minimum. It now says Minimum, so Stats by level counts it right.');
	});
});
