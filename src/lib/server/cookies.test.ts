import { expect, it } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { cookiesFor } from './cookies';

it('a cookie is for https only where the page is, whether it is set or deleted', () => {
	for (const [address, secure] of [['https://habits.example.org', true], ['http://localhost:3000', false]] as const) {
		const out: unknown[] = [];
		const cookies = { set: (n: string, _: string, o: object) => out.push([n, o]), delete: (n: string, o: object) => out.push([n, o]) } as unknown as Cookies;
		cookiesFor(cookies, address);
		cookies.set('a', '1', { path: '/', httpOnly: true });
		cookies.delete('b', { path: '/' });
		expect(out).toEqual([['a', { path: '/', httpOnly: true, secure }], ['b', { path: '/', secure }]]);
	}
});
