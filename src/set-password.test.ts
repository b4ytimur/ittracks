// scripts/set-password.mjs --reset sets a new password for a forgotten one, on the server's own machine: it signs the
// account out everywhere, refuses what it can't do in a sentence, and never prints the password.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { hash, verify } from '@node-rs/argon2';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let dir: string;
let path: string;
const NEW = 'a brand new secret';

beforeEach(async () => {
	dir = mkdtempSync(join(tmpdir(), 'ittracks-set-password-'));
	path = join(dir, 'ittracks.db');
	const sqlite = new Database(path);
	migrate(drizzle(sqlite), { migrationsFolder: './drizzle' });
	const old = await hash('the old password');
	sqlite.prepare('insert into account (id, username, password_hash, created_at) values (?, ?, ?, ?)').run('a1', 'sam', old, 1);
	sqlite.prepare('insert into account (id, username, password_hash, created_at) values (?, ?, ?, ?)').run('a2', 'robin', old, 2);
	const later = Math.floor(Date.now() / 1000) + 86_400;
	sqlite.prepare('insert into auth_session (id, account_id, expires_at) values (?, ?, ?)').run('s1', 'a1', later);
	sqlite.prepare('insert into auth_session (id, account_id, expires_at) values (?, ?, ?)').run('s2', 'a1', later);
	sqlite.prepare('insert into auth_session (id, account_id, expires_at) values (?, ?, ?)').run('s3', 'a2', later);
	sqlite.close();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (args: string[], password?: string) => {
	const env = { ...process.env, ITTRACKS_NEW_PASSWORD: password };
	if (password === undefined) delete env.ITTRACKS_NEW_PASSWORD;
	const r = spawnSync(process.execPath, ['scripts/set-password.mjs', '--db', path, ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
	return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const read = () => {
	const sqlite = new Database(path, { readonly: true });
	const accounts = sqlite.prepare('select id, password_hash as hash from account order by created_at').all() as { id: string; hash: string }[];
	const sessions = (sqlite.prepare('select account_id as a from auth_session order by id').all() as { a: string }[]).map((s) => s.a);
	sqlite.close();
	return { accounts, sessions };
};

describe('--reset', () => {
	it('sets the new password and signs that account out everywhere, never printing it', async () => {
		const r = run(['--reset', 'sam'], NEW);
		expect(r.code).toBe(0);
		expect(r.out).toMatch(/^Done\. sam has a new password\. Signed out the 2 devices signed in as sam\. Sign in with the new password\.\n$/);
		expect(r.out).not.toContain(NEW);
		const { accounts, sessions } = read();
		expect(await verify(accounts[0].hash, NEW)).toBe(true);
		expect(await verify(accounts[1].hash, 'the old password')).toBe(true);
		expect(sessions).toEqual(['a2']);
	});
	it('names the accounts there when the name is not one, and changes nothing', async () => {
		const r = run(['--reset', 'alex'], NEW);
		expect(r.code).toBe(1);
		expect(r.out).toBe('There is no account called alex here. The accounts here: sam, robin. Nothing was changed.\n');
		expect(await verify(read().accounts[0].hash, 'the old password')).toBe(true);
	});
	it('refuses a short password, and asks for a terminal when there is none and no password given', async () => {
		expect(run(['--reset', 'sam'], 'short')).toEqual({ code: 1, out: 'Use a password of at least 8 characters in ITTRACKS_NEW_PASSWORD. Nothing was changed.\n' });
		const r = run(['--reset', 'sam']);
		expect(r.code).toBe(1);
		expect(r.out).toMatch(/^There is no terminal to ask in\. .+ITTRACKS_NEW_PASSWORD\. Nothing was changed\.\n$/);
		expect(read().sessions).toEqual(['a1', 'a1', 'a2']);
	});
});

it('without --reset, says how to reset when every account has a password', () => {
	const r = run([]);
	expect(r.code).toBe(0);
	expect(r.out).toMatch(/Nothing was changed\. For a forgotten one, run this again with --reset <username>\.\n$/);
});
