// The key "Say anything" uses, and the model it asks: kept together beside the database, in the file no backup, export or
// sync has (secrets.ts). Without a key it is off, and the server makes no connection for it.
import { connection } from '../db';
import { secretsBeside } from '../secrets';
import { DEFAULT_MODEL, isModel, type ModelId } from '#lib/tell/tell.ts';
import { ActionError } from '../core/actor';
import type { Brain } from './brain';

interface Kept {
	key: string;
	model: ModelId;
}
const name = (accountId: string) => `tell:${accountId}`;
const secrets = () => secretsBeside(connection().path);

function kept(accountId: string): Kept | null {
	const raw = secrets().read(name(accountId));
	if (!raw) return null;
	const { key, model } = JSON.parse(raw) as { key: string; model: unknown };
	// A model this version doesn't know any more: the usual one.
	return { key, model: isModel(model) ? model : DEFAULT_MODEL };
}

/** What a page may know: the model, and the end of the key to tell it by. Null: it is off. */
export function tellSetting(accountId: string): { model: ModelId; hint: string } | null {
	const k = kept(accountId);
	return k && { model: k.model, hint: k.key.slice(-4) };
}
/** What a key is made of: nothing a request's header couldn't carry, which would be said with the key in it. */
const KEY = /^[\x21-\x7e]{20,300}$/;

/** Keep a key once Anthropic has taken it for the model, or only another model for the key there is. */
export async function keepTell(accountId: string, set: { key?: string; model: string }): Promise<void> {
	if (!isModel(set.model)) throw new ActionError('invalid', 'Not saved: there is no such model.');
	if (set.key !== undefined && !KEY.test(set.key)) throw new ActionError('invalid', 'Not saved: that isn’t a key. Copy the whole of it, without spaces.');
	const key = set.key ?? kept(accountId)?.key;
	if (!key) throw new ActionError('conflict', 'Not saved: there is no key yet.');
	if (set.key !== undefined) {
		const why = await (await import('./claude')).tryKey(key, set.model);
		if (why) throw new ActionError('invalid', why.kind === 'key' ? 'Not saved: Anthropic doesn’t take this key. Copy the whole of it again, or make a new one.' : `Not saved. ${why.message}`);
	}
	secrets().write(name(accountId), JSON.stringify({ key, model: set.model } satisfies Kept));
}
export const forgetTell = (accountId: string) => secrets().write(name(accountId), null);

/** The brain this account's key and model ask for; null while it is off. Anthropic's SDK is read only once it is needed. */
export async function brainOf(accountId: string): Promise<Brain | null> {
	const k = kept(accountId);
	return k && (await import('./claude')).claude(k);
}
