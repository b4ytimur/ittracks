// Retiring hints from a tab: each retire reaches the server, also when another tab or device changed the list since
// this one read it (the save is refused, the list is read again, and it is sent once more), and when one found no
// answer (it goes with the next). Settings saves over what the server holds once the retires under way are done.
// A page shows its own notice: the last page's hints, still listed while the next page draws, are not asked.
import { beforeEach, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ page: { data: { hints: [] as string[] }, route: { id: null as string | null } }, server: [] as string[], down: false, sent: [] as { set: string[]; was: string[] }[] }));
vi.mock('$app/state', () => ({ page: app.page }));
// Reading the page's data again: the app frame's hints as the server has them now, in a new list.
vi.mock('$app/navigation', () => ({ refreshAll: vi.fn(async () => void (app.page.data = { hints: app.server.slice() })) }));

const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);

beforeEach(() => {
	vi.resetModules();
	app.page.data = { hints: [] };
	app.page.route = { id: null };
	app.server = [];
	app.down = false;
	app.sent = [];
	// /api/settings as settings-patch.ts checks it: refused when the list is neither what was read nor what is set.
	vi.stubGlobal(
		'fetch',
		vi.fn(async (_url: string, init: { body: string }) => {
			if (app.down) throw new TypeError('Failed to fetch');
			const { set, was } = JSON.parse(init.body) as { set: { hints: string[] }; was: { hints: string[] } };
			app.sent.push({ set: set.hints, was: was.hints });
			if (!same(app.server, was.hints) && !same(app.server, set.hints)) return new Response(JSON.stringify({ moved: ['hints'] }), { status: 409 });
			app.server = set.hints;
			return new Response('{}', { status: 200 });
		})
	);
});

const load = async () => (await import('./hints-client.svelte.ts')) as typeof import('./hints-client.svelte.ts') & { retireHint: (id: string) => void };

it('saves a retire over the list the page read, and the next one over the list it saved', async () => {
	app.page.data = { hints: ['a'] };
	app.server = ['a'];
	const h = await load();
	h.retireHint('b');
	expect(h.seenHints()).toEqual(['a', 'b']);
	await h.hintsHeld();
	h.retireHint('c');
	expect(await h.hintsHeld()).toEqual(['a', 'b', 'c']);
	expect(app.server).toEqual(['a', 'b', 'c']);
	expect(app.sent.map((s) => s.was)).toEqual([['a'], ['a', 'b']]);
});

it('two retires at once both reach the server', async () => {
	const h = await load();
	h.retireHint('a');
	h.retireHint('b');
	expect(await h.hintsHeld()).toEqual(['a', 'b']);
	expect(app.server).toEqual(['a', 'b']);
});

it('when another device changed the list, reads it again and sends the retire once more, and the tab is not stuck', async () => {
	const h = await load();
	h.retireHint('a');
	await h.hintsHeld();
	// Another device retires b; this tab still holds [a].
	app.server = ['a', 'b'];
	h.retireHint('c');
	await h.hintsHeld();
	expect(app.server).toEqual(['a', 'b', 'c']);
	// Refused over [a], then sent over the list read again.
	expect(app.sent.slice(1)).toEqual([
		{ was: ['a'], set: ['a', 'c'] },
		{ was: ['a', 'b'], set: ['a', 'b', 'c'] }
	]);
	h.retireHint('d');
	expect(await h.hintsHeld()).toEqual(['a', 'b', 'c', 'd']);
	expect(app.server).toEqual(['a', 'b', 'c', 'd']);
});

it('keeps a hint brought back elsewhere back: only what this tab has not saved yet goes with the retry', async () => {
	const h = await load();
	h.retireHint('a');
	await h.hintsHeld();
	// Settings on another device: every hint shows again.
	app.server = [];
	h.retireHint('b');
	await h.hintsHeld();
	expect(app.server).toEqual(['b']);
});

it('sends a retire that found no answer with the next one', async () => {
	const h = await load();
	app.down = true;
	h.retireHint('a');
	await h.hintsHeld();
	expect(app.server).toEqual([]);
	app.down = false;
	h.retireHint('b');
	await h.hintsHeld();
	expect(app.server).toEqual(['a', 'b']);
});

it('reads the page’s data once it is newer than this tab’s last save', async () => {
	const h = await load();
	h.retireHint('a');
	await h.hintsHeld();
	// Something else read the page again, with what another device retired since.
	app.server = ['a', 'z'];
	app.page.data = { hints: ['a', 'z'] };
	expect(await h.hintsHeld()).toEqual(['a', 'z']);
	h.retireHint('b');
	await h.hintsHeld();
	expect(app.sent.at(-1)).toEqual({ was: ['a', 'z'], set: ['a', 'z', 'b'] });
});

it('forgets what the tab retired once Settings saved the list', async () => {
	const h = await load();
	h.retireHint('a');
	await h.hintsHeld();
	h.forgetRetired();
	expect(h.seenHints()).toEqual([]);
});

it('a page asks only its own hints which stands: the last page’s are still listed as it draws', async () => {
	const h = await load();
	const { render } = await import('svelte/server');
	const Hint = (await import('./ui/Hint.svelte')).default;
	const [key, list] = h.noticesEntry();
	// Today's tour, listed until Today goes: asked now, it would read Today's state against the Habits page's data.
	list.askers = [{ route: '/(app)', wants: () => { throw new TypeError("Cannot read properties of undefined (reading 'some')"); } }];
	app.page.route = { id: '/(app)/habits' };
	const { body } = render(Hint, { props: { id: 'views-sentence' }, context: new Map([[key, list]]) });
	expect(body).toContain('data-hint="views-sentence"');
});

it('a reload of a page whose hint was put away with Got it draws none, and the next page asks again', async () => {
	const h = await load();
	const { render } = await import('svelte/server');
	const Hint = (await import('./ui/Hint.svelte')).default;
	app.page.route = { id: '/(app)/habits' };
	const draw = (quiet: boolean) => render(Hint, { props: { id: 'views-sentence' }, context: new Map([h.noticesEntry(quiet)]) }).body;
	expect(draw(true)).not.toContain('data-hint');
	expect(draw(false)).toContain('data-hint="views-sentence"');
	// The quiet holds for the page opened, not the next one moved to.
	(await import('./turn.svelte')).nextTurn();
	expect(draw(true)).toContain('data-hint="views-sentence"');
});
