import { describe, expect, it } from 'vitest';
import { readScreen, screenSaid } from './wide.ts';

describe('what the browser says of its screen', () => {
	it('comes back from the cookie as it was said', () => {
		expect(readScreen(screenSaid(true, false))).toEqual({ wide: true, phone: false });
		expect(readScreen(screenSaid(false, true))).toEqual({ wide: false, phone: true });
		expect(readScreen(screenSaid(false, false))).toEqual({ wide: false, phone: false });
	});
	it('nothing said yet is neither', () => expect(readScreen(undefined)).toEqual({ wide: false, phone: false }));
});
