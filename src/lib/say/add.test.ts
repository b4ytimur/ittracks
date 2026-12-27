// Where Add goes next: the page it is on stays where it is and reads itself again, any other is opened.
import { beforeEach, expect, it, vi } from 'vitest';

const went = vi.hoisted(() => ({ goto: vi.fn(), refreshAll: vi.fn() }));
vi.mock('$app/navigation', () => went);
vi.mock('$app/forms', () => ({ deserialize: JSON.parse }));
vi.mock('#lib/hints-client.svelte.ts', () => ({ retireHint: vi.fn() }));
vi.mock('#lib/toast.svelte.ts', () => ({ showToast: vi.fn() }));
import { addFrom } from './add';

const answer = (body: object) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body))));
beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal('location', new URL('http://localhost/gallery?pack=gym'));
	answer({ type: 'success', data: { added: { habitId: 'h1', path: '/', name: 'Read', habits: 1, tasks: 0, made: {}, pack: null } } });
});

it('stays on the page it is on, once what held it is closed', async () => {
	const closed = vi.fn(() => expect(went.refreshAll).not.toHaveBeenCalled());
	expect(await addFrom('/gallery/reading?/add', new FormData(), '/gallery?pack=gym', closed)).toBe('');
	expect(closed).toHaveBeenCalledOnce();
	expect(went.refreshAll).toHaveBeenCalledOnce();
	expect(went.goto).not.toHaveBeenCalled();
});
it('goes on to any other page', async () => {
	await addFrom('?/add', new FormData());
	expect(went.goto).toHaveBeenLastCalledWith('/', { refreshAll: true });
	await addFrom('?/add', new FormData(), (a) => `/habits/${a.habitId}`);
	expect(went.goto).toHaveBeenLastCalledWith('/habits/h1', { refreshAll: true });
});
it('says why it was not added, and leaves the page and the sheet as they are', async () => {
	answer({ type: 'failure', data: { error: 'Pick a day.' } });
	const closed = vi.fn();
	expect(await addFrom('?/add', new FormData(), '/gallery', closed)).toBe('Pick a day.');
	expect(closed).not.toHaveBeenCalled();
	expect(went.goto).not.toHaveBeenCalled();
});
