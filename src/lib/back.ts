// What a back link says: the page it goes to, named as its tab is, or the day for a past day (TS.15). Never just "Back".
const TABS: Record<string, string> = { '': 'Today', habits: 'Habits', library: 'Library', history: 'History', journal: 'History', stats: 'Stats', settings: 'Settings' };

export function backLabel(href: string): string {
	// A past day is Today with a date: /?day=2026-11-25.
	const day = /^\/\?(?:[^#]*&)?day=(\d{4}-\d{2}-\d{2})/.exec(href)?.[1];
	if (day) return new Date(day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long' });
	const [, first = ''] = href.split(/[?#]/)[0].split('/');
	return TABS[first] ?? 'Back';
}
