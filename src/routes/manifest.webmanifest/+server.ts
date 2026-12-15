// The web app manifest, with home screen shortcuts (long-press the app icon) for the
// habits the user pinned. Served with the session cookie (crossorigin="use-credentials").
// A habit to break has nothing to open today, so its shortcut logs a slip, with Undo on Today. A pinned habit that is
// archived or deleted waits off the menu and holds no place in it, so the next one takes its place.
import { json } from '@sveltejs/kit';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { habit } from '#lib/server/db/schema.ts';
import { getSettings } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

const icon = [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }];

export const GET: RequestHandler = ({ locals }) => {
	const shortcuts: { name: string; short_name?: string; url: string; icons: typeof icon }[] = [
		{ name: 'Today', url: '/', icons: icon }
	];
	if (locals.account) {
		const pinned = getSettings(locals.account.id).pinned;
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
			const slip = h.direction === 'break';
			// The phone keeps this menu and shows it to anyone holding it: a private habit is in it without its name.
			const name = locals.privacy?.passcode && locals.privacy.all.has(h.id) ? 'a private habit' : h.name;
			shortcuts.push({ name: slip ? `Log a slip: ${name}` : `Log ${name}`, short_name: name.slice(0, 12), url: `/q/${h.id}${slip ? '?value=1' : ''}`, icons: icon });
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
			shortcuts: shortcuts.slice(0, 5)
		},
		{ headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' } }
	);
};
