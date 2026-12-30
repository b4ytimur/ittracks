// What the assistant may call: the app's own actions (core/actions.ts), without those that take back by an id only a
// screen has, and without the ways to say "apply": whether something is saved is not for it to say.
import { catalog } from '../core/actions';
import type { Actor } from '../core/actor';
import type { Tool } from './brain';

/** Taking back a whole change is the person's, on the screen. log_plan has no Undo at all, focus time is given on the timer and in History, and the event log is of no use in an answer. */
const LEFT_OUT = new Set(['log_restore', 'setup_undo', 'bulk_undo', 'log_plan', 'log_focus', 'events']);
/** Fields of an input the gate fills in itself. */
export const OURS: Record<string, string[]> = { setup: ['apply', 'check'], bulk: ['apply'], log_many: ['apply', 'check'] };

const HERE = 'Here you only send what should change: the app saves it or asks the person by itself, so there is no apply, check or undo to send. ';

type Schema = { properties?: Record<string, unknown> } & Record<string, unknown>;
function without(schema: Schema, names: string[]): Schema {
	const { $schema: _, ...rest } = schema;
	if (!names.length) return rest;
	return { ...rest, properties: Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([k]) => !names.includes(k))) };
}

export const offered = (name: string) => !LEFT_OUT.has(name);

export const toolsFor = (actor: Actor): Tool[] =>
	catalog(actor)
		.actions.filter((a) => offered(a.name))
		.map((a) => ({ name: a.name, description: `${a.name in OURS ? HERE : ''}${a.description}`, input: without(a.input as Schema, OURS[a.name] ?? []) }));

/** A call's input without what isn't its to say. */
export function given(name: string, input: unknown): Record<string, unknown> {
	const o = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
	return Object.fromEntries(Object.entries(o).filter(([k]) => !(OURS[name] ?? []).includes(k)));
}
