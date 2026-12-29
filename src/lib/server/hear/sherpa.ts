// Speech to words with sherpa-onnx, on this server's own processor: nothing that is said leaves it. The engine runs in a
// process of its own (engine.js), started when somebody may talk soon and ended when nobody has for a while, since it
// takes seconds to start and holds about a gigabyte of memory.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import engine from './engine.js?raw';
import type { Dictation, Scribe } from './scribe';

const LIBRARY = 'sherpa-onnx-node';
/** Nobody talked or was about to for this long: the engine ends. */
const REST_MS = 10 * 60_000;

/** The library's file, or null where it isn't installed: it is optional, and there is none for every system. */
export function library(): string | null {
	try {
		return createRequire(import.meta.url).resolve(LIBRARY);
	} catch {
		return null;
	}
}

/** Whether it starts here: what it is built on isn't on every system it can be installed on (a Linux without glibc). */
export function runs(lib = library()): Promise<boolean> {
	return new Promise((ok) => (lib ? execFile(process.execPath, ['-e', 'require(process.argv[1])', lib], (e) => ok(!e)) : ok(false)));
}

interface Answer {
	n: number;
	words?: string;
	failed?: string;
}

/** `dir`: where the model's files are (model.ts). `run`: for a test, another program in the engine's place. */
export function sherpa(dir: string, o: { run?: string; library?: string } = {}): Scribe {
	let child: ChildProcess | null = null;
	let rest: ReturnType<typeof setTimeout> | undefined;
	let next = 1;
	const waiting = new Map<number, { ok: (words: string) => void; no: (e: Error) => void }>();

	function running(): ChildProcess {
		if (child) return child;
		const lib = o.library ?? library();
		if (!lib) throw new Error(`${LIBRARY} is not installed`);
		// Half of the processors, so the rest of the server goes on; more than four make it no faster.
		const threads = Math.max(1, Math.min(4, availableParallelism() >> 1));
		const c = spawn(process.execPath, ['-e', o.run ?? engine, lib, dir, String(threads)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'advanced' });
		const gone = (why: string) => {
			if (child !== c) return;
			child = null;
			clearTimeout(rest);
			for (const w of waiting.values()) w.no(new Error(why));
			waiting.clear();
		};
		c.on('message', (a: Answer) => {
			const w = waiting.get(a.n);
			waiting.delete(a.n);
			if (a.failed !== undefined) w?.no(new Error(a.failed));
			else w?.ok(a.words ?? '');
		});
		c.on('error', (e) => gone(e.message));
		c.on('exit', (code, signal) => gone(`the speech engine ended (${signal ?? code})`));
		// It never keeps the server from ending.
		c.unref();
		c.channel?.unref();
		return (child = c);
	}
	function ask(m: { id: string; sound?: Float32Array; end?: true }): Promise<string> {
		return new Promise((ok, no) => {
			const n = next++;
			const c = running();
			waiting.set(n, { ok, no });
			c.send({ n, ...m }, (e) => e && waiting.delete(n) && no(e));
			stay();
		});
	}
	function stay() {
		clearTimeout(rest);
		rest = setTimeout(close, REST_MS);
		rest.unref();
	}
	function close() {
		clearTimeout(rest);
		child?.kill();
	}
	return {
		start(): Dictation {
			const id = `d${next++}`;
			return {
				take: (sound) => ask({ id, sound }),
				end: () => ask({ id, end: true }),
				drop: () => void child?.send({ id, drop: true }, () => undefined)
			};
		},
		wake() {
			running();
			stay();
		},
		close
	};
}
