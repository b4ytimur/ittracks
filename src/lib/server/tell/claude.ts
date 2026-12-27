// The Claude API as a brain (brain.ts), through Anthropic's own SDK. Nothing outside this file knows how it is called.
import Anthropic from '@anthropic-ai/sdk';
import { MODELS, type ModelId } from '#lib/tell/tell.ts';
import { BrainError, type Brain, type Mind, type Result, type Step, type Tool, type TroubleKind } from './brain';

/** Thinking counts towards it. */
const MAX_TOKENS = 8000;

function kindOf(e: unknown): TroubleKind {
	if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError) return 'slow';
	if (e instanceof Anthropic.APIConnectionError) return 'offline';
	if (!(e instanceof Anthropic.APIError)) return 'other';
	const status: number | undefined = e.status;
	if (status === 401 || status === 403) return 'key';
	if (status === 402) return 'money';
	if (status === 413) return 'long';
	if (status === 429) return 'limit';
	return status && status >= 500 ? 'busy' : 'other';
}
/** The same failure in this app's words. The key is never in what is thrown or logged. */
function failed(e: unknown): BrainError {
	const kind = kindOf(e);
	if (kind === 'other') console.error('the Claude API answered', e instanceof Anthropic.APIError ? `${e.status}: ${e.message}` : e);
	return new BrainError(kind, e);
}

const clientFor = (key: string) => new Anthropic({ apiKey: key, authToken: null, maxRetries: 1, timeout: 60_000 });

export function claude({ key, model }: { key: string; model: ModelId }): Brain {
	const client = clientFor(key);
	return {
		start(rules: string, tools: Tool[]): Mind {
			// Only ever added to, and what the model said goes back unchanged: its thinking is only good in the conversation it was in.
			const messages: Anthropic.MessageParam[] = [];
			const step = async (content: Anthropic.MessageParam['content'], signal: AbortSignal): Promise<Step> => {
				messages.push({ role: 'user', content });
				let r: Anthropic.Message;
				try {
					r = await client.messages.create(
						{
							model,
							max_tokens: MAX_TOKENS,
							thinking: { type: 'adaptive' },
							output_config: { effort: MODELS[model].effort },
							// The rules and the tools are the same every time, so they are read from the cache; so is the talk so far.
							system: [{ type: 'text', text: rules, cache_control: { type: 'ephemeral' } }],
							cache_control: { type: 'ephemeral' },
							tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input as Anthropic.Tool.InputSchema })),
							messages
						},
						{ signal }
					);
				} catch (e) {
					throw failed(e);
				}
				if (r.stop_reason === 'refusal') throw new BrainError('refused');
				// Cut off, or not in the shape asked for: no call in it is run.
				if (r.stop_reason !== 'end_turn' && r.stop_reason !== 'tool_use') throw new BrainError(r.stop_reason === 'max_tokens' ? 'long' : 'other');
				messages.push({ role: 'assistant', content: r.content });
				return {
					calls: r.stop_reason === 'tool_use' ? r.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use').map(({ id, name, input }) => ({ id, name, input })) : [],
					text: r.content
						.filter((b): b is Anthropic.TextBlock => b.type === 'text')
						.map((b) => b.text)
						.join('\n')
						.trim()
				};
			};
			return {
				hear: (text, signal) => step(text, signal),
				results: (results: Result[], signal) => step(results.map((x) => ({ type: 'tool_result', tool_use_id: x.id, content: x.text, ...(x.failed ? { is_error: true } : {}) })), signal)
			};
		}
	};
}

/** Whether Anthropic takes the key for this model: null, or why not. It asks for the model's name only, which costs nothing. */
export async function tryKey(key: string, model: ModelId): Promise<BrainError | null> {
	try {
		await clientFor(key).models.retrieve(model);
		return null;
	} catch (e) {
		return failed(e);
	}
}
