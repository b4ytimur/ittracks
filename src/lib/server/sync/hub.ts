// A server that others sync through. It keeps the group's files, answers for them to the computers signed in here,
// and is one of the group itself: that is how a phone's browser, which only has this server's pages, sees what they
// did and they see what it did. Boot makes one where the config says so (`syncServer`).
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { READS, type SignedIn } from '#lib/sync/http-store.ts';
import { refusal, serveFiles } from '#lib/sync/serve.ts';
import { checkPassword } from '../auth';
import type { Conn } from '../db';
import { PASSWORD_TRIES, throttle } from '../throttle';
import { addComputer, computerFrom, computers, freeDevice, mayWriteAs, removeComputer, type Computer } from './device-keys';
import { createGroup, holds } from './groups';
import { isAlone, memberOf, type Sync, type SyncConfig } from './service';

/** Where the groups' files are, beside the database. */
const GROUPS = 'ittracks-sync';
const form = z.object({ username: z.string().max(200), password: z.string().max(1000), name: z.string().max(200), device: z.string().max(100).optional() });

export interface Hub {
	/** Signs a computer in with this server's password: it gets a key of its own, and which group to join. The first one starts the group, with what is here. */
	enroll(request: Request): Promise<Response>;
	/** Takes a computer's own key away, as it asks: it left. */
	leave(request: Request): Response;
	/** The computers signed in here, the first first. */
	computers(): Computer[];
	/** Accepts one no more: it keeps what it has. False when it isn't there. */
	remove(id: string): boolean;
	/** The group's files, for a computer that is signed in. `name`: '' for the list of them. */
	files(request: Request, name: string): Promise<Response>;
}
export interface HubParts {
	conn: Conn;
	schema: number;
	migrations: string;
	/** What syncs this database now; null while it is in no group. */
	sync: () => Sync | null;
	/** Starts that, once the database has come into a group. */
	restart: () => Promise<void>;
}

export function createHub({ conn, schema, migrations, sync, restart }: HubParts): Hub {
	/** One for the whole server: it is one person's. */
	const tries = throttle(PASSWORD_TRIES);
	return {
		computers,
		remove: removeComputer,
		async enroll(request) {
			const asked = form.safeParse(await request.json().catch(() => null));
			if (!asked.success) return refusal(400, 'form');
			const wait = tries.wait();
			if (wait) {
				const later = refusal(429, 'wait');
				later.headers.set('retry-after', String(Math.ceil(wait / 1000)));
				return later;
			}
			tries.started();
			const { username, password, name, device } = asked.data;
			const account = await checkPassword(username.trim(), password);
			if (!account) return refusal(401, 'password');
			tries.passed();
			if (account === 'no-password') return refusal(403, 'no-password');
			if (!isAlone(conn, account)) return refusal(409, 'many-accounts');
			if (!memberOf(conn)) {
				const config: SyncConfig = { account, store: { kind: 'folder', path: join(dirname(conn.sqlite.name), GROUPS) }, keeps: true };
				createGroup(conn, config, schema, migrations);
				await restart();
			}
			if (device) freeDevice(device);
			// What it starts from, as it is now.
			await sync()!.snapshot();
			const answer: SignedIn = { key: addComputer(account, name), group: memberOf(conn)!.group, holds: holds(conn) };
			return Response.json(answer, { headers: { 'cache-control': 'no-store' } });
		},
		leave(request) {
			const computer = computerFrom(request);
			if (!computer) return refusal(401, 'revoked');
			removeComputer(computer.id);
			return new Response(null, { status: 204 });
		},
		async files(request, name) {
			const computer = computerFrom(request);
			if (!computer) return refusal(401, 'revoked');
			const [now, self] = [sync(), memberOf(conn)];
			if (!now || !self) return refusal(404, 'no-sync');
			const answer = await serveFiles({ ...now.files, own: (device) => mayWriteAs(computer, device, self.device), came: () => void now.now() }, request, name);
			answer.headers.set(READS, String(schema));
			return answer;
		}
	};
}
