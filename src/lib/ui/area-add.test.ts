import { afterEach, describe, expect, it, vi } from 'vitest';
import { addAreaNamed, areaAddProblem } from './area-add';

afterEach(() => vi.unstubAllGlobals());

describe('adding an Area where it is needed', () => {
	it('gives back the new Area, and says when one of that name was there', async () => {
		const sent: unknown[] = [];
		vi.stubGlobal('fetch', async (_: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ id: 'a1', existed: false }))));
		expect(await addAreaNamed('Home')).toEqual({ ok: true, area: { id: 'a1', existed: false } });
		expect(sent).toEqual([{ op: 'add', name: 'Home' }]);
		vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'a2', existed: true })));
		expect(await addAreaNamed('Home')).toEqual({ ok: true, area: { id: 'a2', existed: true } });
	});

	it('says no connection, not a refused name, when nothing answers or the answer is not ittracks’', async () => {
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('offline');
		});
		const offline = await addAreaNamed('Home');
		expect(offline.ok).toBe(false);
		expect(!offline.ok && offline.error).toMatch(/can’t be reached/);
		// A network's sign-in page answers 200 with a page, not with an Area.
		vi.stubGlobal('fetch', async () => new Response('<html>Sign in to the Wi-Fi</html>', { headers: { 'content-type': 'text/html' } }));
		const portal = await addAreaNamed('Home');
		expect(!portal.ok && portal.error).toMatch(/can’t be reached/);
		expect(!portal.ok && portal.error).not.toMatch(/another name/i);
	});

	it('says what to do for each refusal, and that nothing was added', () => {
		expect(areaAddProblem('Home', 400)).toMatch(/1 to 40 characters/);
		expect(areaAddProblem('Home', 401)).toMatch(/signed out/);
		expect(areaAddProblem('Home', 500)).toMatch(/couldn’t save it/);
		for (const s of [null, 200, 400, 401, 500]) {
			expect(areaAddProblem('Home', s)).toMatch(/^Couldn’t add Home: /);
			expect(areaAddProblem('Home', s)).not.toMatch(/another name|Are you online/i);
		}
	});
});
