// Signing in with a password, with a wait after a few wrong ones. Counted for the username, which is what someone
// guessing goes after, and for the address asking, which may try many names. In memory: a restart starts over.
import { checkPassword } from './auth';
import { ADDRESS_TRIES, PASSWORD_TRIES, throttles } from './throttle';

export type SignedIn = { account: string } | { refused: 'password' | 'no-password' } | { /** ms until the next try is taken. */ wait: number };

export function createSignIn(check = checkPassword, now = () => Date.now()) {
	const names = throttles(PASSWORD_TRIES, now);
	const addresses = throttles(ADDRESS_TRIES, now);
	/** `address`: where it is asked from; null where that isn't known. A name nobody has waits like any other. */
	return async (username: string, password: string, address: string | null): Promise<SignedIn> => {
		const tries = [names(username.slice(0, 200)), ...(address ? [addresses(address)] : [])];
		const wait = Math.max(...tries.map((t) => t.wait()));
		if (wait) return { wait };
		for (const t of tries) t.started();
		const account = await check(username, password);
		if (!account) return { refused: 'password' };
		// It has none: nobody guessed anything.
		for (const t of tries) t.passed();
		return account === 'no-password' ? { refused: account } : { account };
	};
}

export const signIn = createSignIn();
