// For tests: setup as an assistant uses it once the user has said yes. One that asks for `apply` is previewed first and
// applied with the check that preview gave, as nothing is saved without one.
import type { Actor } from './actor';
import { runAction } from './actions';

export function runAgreed(actor: Actor, name: string, input: unknown): unknown {
	const asked = input as { apply?: boolean; check?: string } | undefined;
	if (name !== 'setup' || !asked?.apply || asked.check) return runAction(actor, name, input);
	const { check } = runAction(actor, name, { ...asked, apply: undefined }) as { check: string };
	return runAction(actor, name, { ...asked, check });
}
