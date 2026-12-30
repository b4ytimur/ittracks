// Speech to words on the server, with stand-ins: a scripted scribe, a small program in the engine's place, and files
// that aren't a model.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RATE, SAMPLES_MAX, SECONDS_MAX } from '#lib/talk/hear.ts';
import { openDb, setConnection, type Conn } from '../db/index';
import { hear, setScribe, tidy, wake, type Piece } from './hear';
import { dropModel, getModel, hearState, modelDir } from './model';
import type { Model } from './nemotron';
import type { Scribe } from './scribe';
import { sherpa } from './sherpa';

let dir: string;
let conn: Conn;
beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), 'hear-'));
	setConnection((conn = openDb(join(dir, 'ittracks.db'))));
});
afterAll(() => {
	conn.close();
	setConnection(null);
	rmSync(dir, { recursive: true, force: true });
});
afterEach(() => setScribe(null));

/** Hears a word for each piece of sound. */
function scripted() {
	const log: string[] = [];
	let n = 0;
	const scribe: Scribe = {
		start() {
			const me = ++n;
			let words = 0;
			const say = () => Array.from({ length: words }, (_, i) => `w${i + 1}`).join(' ');
			return {
				take: async (s) => (log.push(`${me}:${s.length}`), s.length && words++, say()),
				end: async () => (log.push(`${me}:end`), `${say()}. <en-US>`),
				drop: () => void log.push(`${me}:drop`)
			};
		},
		wake: () => void log.push('wake'),
		close: () => void log.push('close')
	};
	setScribe(scribe);
	return log;
}
const piece = (n: number, o: Partial<Piece> = {}): Piece => ({ id: 'a', n, sound: new Float32Array(n ? 10 : 0), ...o });

describe('what somebody says, in pieces', () => {
	it('gives the words so far with each, and the last ones without the tag the model adds', async () => {
		const log = scripted();
		expect(await hear('me', piece(0))).toEqual({ words: '' });
		expect(await hear('me', piece(1))).toEqual({ words: 'w1' });
		expect(await hear('me', piece(2, { last: 'end' }))).toEqual({ words: 'w1 w2.' });
		expect(log).toEqual(['1:0', '1:10', '1:10', '1:end']);
	});
	it('hears a piece sent twice once, the last one too', async () => {
		const log = scripted();
		await hear('me', piece(0));
		expect(await hear('me', piece(1))).toEqual(await hear('me', piece(1)));
		const end = piece(2, { last: 'end' });
		expect(await hear('me', end)).toEqual(await hear('me', end));
		expect(log).toEqual(['1:0', '1:10', '1:10', '1:end']);
	});
	it('refuses a piece out of its place, rather than leave words out', async () => {
		scripted();
		await expect(hear('me', piece(3))).rejects.toMatchObject({ code: 'conflict' });
		await hear('me', piece(0));
		await expect(hear('me', piece(2))).rejects.toMatchObject({ code: 'conflict' });
	});
	it('keeps two people apart, and lets go of what was before when one starts again', async () => {
		const log = scripted();
		await hear('me', piece(0));
		await hear('you', piece(0));
		await hear('me', piece(1));
		expect(await hear('you', piece(1))).toEqual({ words: 'w1' });
		await hear('me', piece(0, { id: 'b' }));
		await hear('you', piece(0, { last: 'drop' }));
		expect(log).toEqual(['1:0', '2:0', '1:10', '2:10', '1:drop', '3:0', '2:drop']);
		expect(await hear('you', piece(0, { id: 'never heard of', last: 'drop' }))).toEqual({ words: '' });
	});
	it('stops somebody who never stops', async () => {
		const log = scripted();
		const sound = new Float32Array(SAMPLES_MAX);
		const most = (SECONDS_MAX * RATE) / SAMPLES_MAX;
		for (let n = 0; n < most; n++) await hear('me', piece(n, { sound }));
		await expect(hear('me', piece(most, { sound }))).rejects.toMatchObject({ code: 'invalid' });
		expect(log.at(-1)).toBe('1:drop');
	});
	it('says so when the engine fails', async () => {
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
		setScribe({ start: () => ({ take: () => Promise.reject(new Error('no')), end: () => Promise.reject(new Error('no')), drop() {} }), wake() {}, close() {} });
		await expect(hear('me', piece(0))).rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('type them') });
		quiet.mockRestore();
	});
	it('wakes the engine for somebody who may talk soon, where there is one', () => {
		wake();
		const log = scripted();
		wake();
		expect(log).toEqual(['wake']);
	});
	it('is off until the model is there', async () => {
		await expect(hear('me', piece(0))).rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('off') });
	});
	it('takes only the tags out', () => expect(tidy(' Zwei Gläser  Wasser, 3 < 4. <de-DE>')).toBe('Zwei Gläser Wasser, 3 < 4.'));
});

describe('the engine in a process of its own', () => {
	const ECHO = `const got = {};
process.on('message', (m) => {
	if (m.drop) return void delete got[m.id];
	if (m.sound?.[0] === 9) process.exit(3);
	got[m.id] = (got[m.id] ?? 0) + (m.sound?.length ?? 0);
	process.send(m.sound?.[0] === 8 ? { n: m.n, failed: 'bad' } : { n: m.n, words: got[m.id] + (m.end ? ' end ' + process.argv[2] : '') });
});
process.on('disconnect', () => process.exit());`;
	it('answers each one by itself, and starts again after it broke', async () => {
		const s = sherpa('/models', { run: ECHO, library: 'x' });
		const [a, b] = [s.start(), s.start()];
		expect(await Promise.all([a.take(new Float32Array(3)), b.take(new Float32Array(5)), a.take(new Float32Array(4))])).toEqual(['3', '5', '7']);
		await expect(b.take(Float32Array.of(8))).rejects.toThrow('bad');
		expect(await a.end()).toBe('7 end /models');
		const broke = Promise.allSettled([b.take(Float32Array.of(9)), b.take(Float32Array.of(1))]);
		expect((await broke).map((r) => r.status)).toEqual(['rejected', 'rejected']);
		expect(await s.start().take(new Float32Array(2))).toBe('2');
		s.close();
	});
	it('starts when it is woken, once, and the first words find it there', async () => {
		const at = join(dir, 'started');
		const s = sherpa('/models', { run: `require('node:fs').appendFileSync(${JSON.stringify(at)}, 'x');${ECHO}`, library: 'x' });
		s.wake();
		s.wake();
		await vi.waitFor(() => expect(existsSync(at)).toBe(true), 5000);
		expect(await s.start().take(new Float32Array(2))).toBe('2');
		expect(readFileSync(at, 'utf8')).toBe('x');
		s.close();
	});
	it('says so where it isn’t installed', async () => {
		await expect(sherpa('/models', { run: 'nonsense(', library: 'x' }).start().take(new Float32Array(1))).rejects.toThrow('ended');
	});
});

describe('the model’s files', () => {
	const DATA: Record<string, string> = { 'http://x/a': 'first file', 'http://x/b': 'the second' };
	const file = (url: string, name: string) => ({ name, url, bytes: DATA[url].length, sha256: createHash('sha256').update(DATA[url]).digest('hex') });
	const model: Model = { name: 'small', files: [file('http://x/a', 'a.onnx'), file('http://x/b', 'b.txt')] };
	const asked: string[] = [];
	const from = (data: Record<string, string>) => (async (url: string) => (asked.push(url), url in data ? new Response(data[url]) : new Response('', { status: 404 }))) as unknown as typeof fetch;

	it('come once, are checked, and go again', async () => {
		expect(hearState(model)).toEqual({ state: 'off', total: 20 });
		const got = getModel(model, from(DATA));
		expect(hearState(model)).toMatchObject({ state: 'getting', total: 20 });
		await got;
		expect(hearState(model)).toEqual({ state: 'on', total: 20 });
		expect(modelDir(model)).toBe(join(dir, 'speech', 'small'));
		expect(readFileSync(join(modelDir(model), 'a.onnx'), 'utf8')).toBe('first file');
		await getModel(model, from(DATA));
		expect(asked).toEqual(['http://x/a', 'http://x/b']);
		dropModel(model);
		expect([hearState(model).state, existsSync(modelDir(model))]).toEqual(['off', false]);
	});
	it('aren’t taken when they are something else, or not there, and the next try goes on from what came', async () => {
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
		await getModel(model, from({ ...DATA, 'http://x/b': 'the sec0nd' }));
		expect(hearState(model)).toMatchObject({ state: 'off', failed: expect.stringContaining('stopped') });
		expect(readdirSync(modelDir(model)).sort()).toEqual(['a.onnx', 'b.txt.partial']);
		asked.length = 0;
		await getModel(model, from(DATA));
		expect([asked, hearState(model).state]).toEqual([['http://x/b'], 'on']);
		dropModel(model);
		quiet.mockRestore();
	});
	it('stop coming when it is turned off meanwhile', async () => {
		const got = getModel(model, (async (_: string, { signal }: RequestInit) => new Promise((_ok, no) => signal!.addEventListener('abort', () => no(new Error('stopped'))))) as unknown as typeof fetch);
		await new Promise((ok) => setTimeout(ok, 300));
		dropModel(model);
		await got;
		expect(hearState(model)).toEqual({ state: 'off', total: 20 });
	});
});
