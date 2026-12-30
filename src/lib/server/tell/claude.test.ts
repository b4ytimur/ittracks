// The Claude API as a brain, against a server that answers as Anthropic's does: what is sent, what is made of each
// answer, and what the person is told when there is none. And the key: kept beside the database, checked first.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrainError, type Tool } from './brain';
import { claude, tryKey } from './claude';
import { calls, failure, KEY, message, model, says, standIn } from './stand-in';

let api: Awaited<ReturnType<typeof standIn>>;
beforeAll(async () => {
	api = await standIn();
});
afterAll(() => api.close());
beforeEach(() => {
	vi.stubEnv('ANTHROPIC_BASE_URL', api.url);
	api.asked.length = api.answers.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

const TOOLS: Tool[] = [{ name: 'log_done', description: 'Log it', input: { type: 'object', properties: { habit: { type: 'string' } } } }];
const soon = () => AbortSignal.timeout(5000);
const start = () => claude({ key: KEY, model: 'claude-haiku-5-5' }).start('The rules', TOOLS);
const kindOf = (p: Promise<unknown>) => p.then(() => 'none', (e) => (e instanceof BrainError ? e.kind : String(e)));

describe('the Claude API', () => {
	it('hears a sentence, asks for a call, and goes on with its result, sending back what the model said as it was', async () => {
		const thought = { type: 'thinking', thinking: '', signature: 'abc' };
		const use = { type: 'tool_use', id: 'toolu_1', name: 'log_done', input: { habit: 'Read' } };
		api.answers.push(message([thought, use], 'tool_use'), says('Done. '));
		const mind = start();
		expect(await mind.hear('I read', soon())).toEqual({ calls: [{ id: 'toolu_1', name: 'log_done', input: { habit: 'Read' } }], text: '' });
		expect(await mind.results([{ id: 'toolu_1', text: '{"saved":true}' }], soon())).toEqual({ calls: [], text: 'Done.' });
		expect(api.asked.map((a) => [a.path, a.key, a.body.model])).toEqual([['/v1/messages', KEY, 'claude-haiku-5-5'], ['/v1/messages', KEY, 'claude-haiku-5-5']]);
		expect(api.asked[0].body.tools).toEqual([{ name: 'log_done', description: 'Log it', input_schema: TOOLS[0].input }]);
		expect(api.asked[1].body.messages).toEqual([
			{ role: 'user', content: 'I read' },
			{ role: 'assistant', content: [thought, use] },
			{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{"saved":true}' }] }
		]);
	});
	it('says a failed call is one', async () => {
		api.answers.push(calls(['log_done', {}]), says('Which?'));
		const mind = start();
		await mind.hear('x', soon());
		await mind.results([{ id: 'toolu_0', text: 'no', failed: true }], soon());
		expect(api.asked[1].body.messages.at(-1)!.content).toMatchObject([{ is_error: true }]);
	});
	it.each([
		['refused', message([], 'refusal')],
		// Cut off in the middle of a call: none of it is run.
		['long', message([{ type: 'tool_use', id: 'a', name: 'log_done', input: {} }], 'max_tokens')],
		['other', message([{ type: 'tool_use', id: 'a', name: 'log_done', input: {} }], 'schema_enforcement_failed')],
		['key', failure(401)],
		['money', failure(402)],
		['long', failure(413)],
		['limit', failure(429)],
		['busy', failure(529)],
		['other', failure(400)]
	])('makes “%s” of what went wrong', async (kind, a) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		api.answers.push(a);
		expect(await kindOf(start().hear('x', soon()))).toBe(kind);
	});
	it('tells no connection from no answer in time', async () => {
		expect(await kindOf(start().hear('x', AbortSignal.abort()))).toBe('slow');
		vi.stubEnv('ANTHROPIC_BASE_URL', 'http://127.0.0.1:9');
		expect(await kindOf(start().hear('x', soon()))).toBe('offline');
	});
	it('never says the key when something goes wrong', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		api.answers.push(failure(400), failure(401));
		const e = await start().hear('x', soon()).catch((e) => e);
		expect(JSON.stringify([e.message, log.mock.calls.map((c) => c.map(String))])).not.toContain(KEY);
		expect((await tryKey(KEY, 'claude-haiku-5-5'))?.message).not.toContain(KEY);
	});
});

describe('the key', () => {
	let dir: string;
	beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'tell-'))));
	afterEach(() => {
		vi.doUnmock('../db');
		vi.resetModules();
		rmSync(dir, { recursive: true, force: true });
	});
	const load = async () => {
		vi.resetModules();
		vi.doMock('../db', () => ({ connection: () => ({ path: join(dir, 'ittracks.db') }) }));
		return import('./key');
	};

	it('is kept once Anthropic takes it, for its account only, and a page is told only its end', async () => {
		const { brainOf, forgetTell, keepTell, tellSetting } = await load();
		expect(tellSetting('a')).toBe(null);
		expect(await brainOf('a')).toBe(null);
		api.answers.push(model);
		await keepTell('a', { key: KEY, model: 'claude-haiku-5-5' });
		expect(api.asked).toMatchObject([{ path: '/v1/models/claude-haiku-5-5', key: KEY }]);
		expect(tellSetting('a')).toEqual({ model: 'claude-haiku-5-5', hint: 'cdef' });
		expect(tellSetting('b')).toBe(null);
		expect(await brainOf('a')).not.toBe(null);
		// Another model keeps the key, and asks nobody.
		await keepTell('a', { model: 'claude-sonnet-5-6' });
		expect(api.asked).toHaveLength(1);
		expect(tellSetting('a')).toEqual({ model: 'claude-sonnet-5-6', hint: 'cdef' });
		forgetTell('a');
		expect(tellSetting('a')).toBe(null);
		expect(readFileSync(join(dir, 'secrets.json'), 'utf8')).not.toContain(KEY);
	});
	it('is not kept when it isn’t one, when Anthropic doesn’t take it, or for a model there isn’t', async () => {
		const { keepTell, tellSetting } = await load();
		await expect(keepTell('a', { key: 'my key', model: 'claude-haiku-5-5' })).rejects.toThrow('isn’t a key');
		await expect(keepTell('a', { key: `${KEY}\n`, model: 'claude-haiku-5-5' })).rejects.toThrow('isn’t a key');
		await expect(keepTell('a', { key: KEY, model: 'gpt' })).rejects.toThrow('no such model');
		await expect(keepTell('a', { model: 'claude-haiku-5-5' })).rejects.toThrow('no key yet');
		expect(api.asked).toEqual([]);
		api.answers.push(failure(401));
		await expect(keepTell('a', { key: KEY, model: 'claude-haiku-5-5' })).rejects.toThrow('doesn’t take this key');
		expect(tellSetting('a')).toBe(null);
	});
});
