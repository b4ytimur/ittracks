// The web app manifest, with home screen shortcuts (long-press the app icon) for the
// habits the user pinned. Served with the session cookie (crossorigin="use-credentials").
// A habit to break has nothing to open today, so its shortcut logs a slip or counts a resisted craving, whichever it was
// set to, with Undo on Today. A pinned habit that is archived or deleted waits off the menu and holds no place in it, so
// the next one takes its place. Today comes last: a phone may show only the first three.
import { json } from '@sveltejs/kit';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { habit } from '#lib/server/db/schema.ts';
import { getSettings, iconTap } from '#lib/server/settings.ts';
import { MAX_PINS } from '#lib/settings/lines.ts';
import type { RequestHandler } from './$types';

const icon = [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }];

/** What a shortcut says and logs: a habit to build opens its quick log, one to break logs at once. */
const BUILD = { says: 'Log', query: '' };
const TAP = { slip: { says: 'Log a slip:', query: '?value=1' }, resisted: { says: 'Resisted:', query: '?craving=1' } };

export const GET: RequestHandler = ({ locals }) => {
	const shortcuts: { name: string; short_name?: string; url: string; icons: typeof icon }[] = [];
	if (locals.account) {
		const settings = getSettings(locals.account.id);
		const { pinned } = settings;
		const rows = pinned.length
			? db
					.select({ id: habit.id, name: habit.name, direction: habit.direction })
					.from(habit)
					.where(and(eq(habit.accountId, locals.account.id), inArray(habit.id, pinned), eq(habit.archived, false), isNull(habit.deleteAfter)))
					.all()
			: [];
		for (const id of pinned) {
			const h = rows.find((r) => r.id === id);
			if (!h) continue;
			const tap = h.direction === 'break' ? TAP[iconTap(settings, h.id)] : BUILD;
			// The phone keeps this menu and shows it to anyone holding it: a private habit is in it without its name, or not at all.
			const kept = locals.privacy?.passcode && locals.privacy.all.has(h.id);
			if (kept && settings.privateQuiet) continue;
			const name = kept ? 'a private habit' : h.name;
			shortcuts.push({ name: `${tap.says} ${name}`, short_name: name.slice(0, 12), url: `/q/${h.id}${tap.query}`, icons: icon });
		}
	}
	return json(
		{
			name: 'ittracks',
			short_name: 'ittracks',
			description: 'A fully customizable habit tracker.',
			start_url: '/',
			scope: '/',
			display: 'standalone',
			background_color: '#fafaf9',
			theme_color: '#2563eb',
			icons: [
				{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
				{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
				{ src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
				{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }
			],
			shortcuts: [...shortcuts.slice(0, MAX_PINS), { name: 'Today', url: '/', icons: icon }]
		},
		{ headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' } }
	);
};
