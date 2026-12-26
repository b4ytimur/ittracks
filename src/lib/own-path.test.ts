import { expect, it } from 'vitest';
import { ownPath } from './own-path';

it('takes a page of this app as it was sent', () => {
	for (const to of ['/', '/history?q=%D0%B9&day=2026-12-01', '/log/1#notes', '/a//b', '/.//x']) expect(ownPath(to), to).toBe(to);
});

it('takes no address that leads elsewhere, however it is written', () => {
	for (const to of ['//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', 'https://evil.example', 'javascript:alert(1)', 'log/1', '', null, undefined, 3]) expect(ownPath(to), String(to)).toBeNull();
});
