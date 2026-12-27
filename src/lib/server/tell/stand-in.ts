// For tests: a server that answers in the place of the Claude API, one prepared answer for each request, and keeps what
// it was asked. The SDK is sent to it by ANTHROPIC_BASE_URL.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Asked {
	path: string;
	key: string | undefined;
	body: { model: string; system: { text: string }[]; tools: { name: string }[]; messages: { role: string; content: unknown }[]; [k: string]: unknown };
}
export interface Answer {
	status?: number;
	body: unknown;
}

export const KEY = 'sk-ant-test-0123456789abcdef';
export const model: Answer = { body: { type: 'model', id: 'claude-haiku-5-5', display_name: 'Haiku', created_at: '2026-01-01T00:00:00Z' } };
export const message = (content: unknown[], stop_reason = 'end_turn'): Answer => ({ body: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
export const says = (text: string) => message([{ type: 'text', text }]);
export const calls = (...all: [name: string, input: object][]) => message(all.map(([name, input], i) => ({ type: 'tool_use', id: `toolu_${i}`, name, input })), 'tool_use');
export const failure = (status: number): Answer => ({ status, body: { type: 'error', error: { type: 'error', message: 'no' } } });

export async function standIn() {
	const asked: Asked[] = [];
	const answers: Answer[] = [];
	const server = createServer((req, res) => {
		let raw = '';
		req.on('data', (d) => (raw += d));
		req.on('end', () => {
			asked.push({ path: req.url!, key: req.headers.authorization?.replace('Bearer ', ''), body: raw ? JSON.parse(raw) : null });
			const a = answers.shift() ?? failure(500);
			res.writeHead(a.status ?? 200, { 'content-type': 'application/json', 'x-should-retry': 'false' }).end(JSON.stringify(a.body));
		});
	});
	await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
	return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked, answers, close: () => new Promise((ok) => server.close(ok)) };
}
