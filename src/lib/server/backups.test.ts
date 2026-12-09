// A copy is the whole database, opens on its own, and only copies are ever deleted from its folder.
import { beforeAll, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from './db';
import { createAccount } from './auth';
import { backupNow, changePlan, copyPath, folderProblem, getBackupState, getPlan, keepBeforeRestore, listCopies, mountOf, runBackup } from './backups';
import { getConfig, setConfigForTests } from './config';

const here = { container: false, mounts: () => '' };
let dir: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	await createAccount('backup', 'correct horse battery');
	dir = mkdtempSync(join(tmpdir(), 'ittracks-backups-'));
	return () => rmSync(dir, { recursive: true, force: true });
});

describe('turning copies on', () => {
	it('starts off', () => expect(getPlan().every).toBe(0));
	it('checks the folder, then makes the first copy at once', async () => {
		const folder = join(dir, 'nightly');
		const r = await changePlan({ every: 24, folder }, { every: 0 }, here);
		expect(r).toMatchObject({ was: { every: 0 }, now: { every: 24, folder } });
		const made = getBackupState().ok!;
		expect(made.folder).toBe(folder);
		const copy = new Database(join(folder, made.file), { readonly: true });
		expect(copy.prepare('select username from account').all()).toEqual([{ username: 'backup' }]);
		copy.close();
	});
	it('a field changed elsewhere is not overwritten', async () => {
		expect(await changePlan({ keep: 5 }, { keep: 12 }, here)).toMatchObject({ status: 409 });
		expect(await changePlan({ keep: 2 }, { keep: 30 }, here)).toMatchObject({ was: { keep: 30 }, now: { keep: 2 } });
	});
	it('a folder that cannot be used is never saved', async () => {
		writeFileSync(join(dir, 'a-file'), 'x');
		expect(await changePlan({ folder: join(dir, 'a-file') }, {}, here)).toMatchObject({ status: 400 });
		expect(await changePlan({ folder: 'relative/path' }, {}, here)).toMatchObject({ status: 400 });
		expect(getPlan().folder).toBe(join(dir, 'nightly'));
	});
});

describe('the copies in the folder', () => {
	it('keep the newest, and nothing else there is touched', async () => {
		const folder = getPlan().folder;
		writeFileSync(join(folder, 'notes.txt'), 'mine');
		await runBackup(new Date('2030-01-01T00:00:00Z'));
		await runBackup(new Date('2030-01-02T00:00:00Z'));
		await runBackup(new Date('2030-01-03T00:00:00Z'));
		expect(readdirSync(folder).sort()).toEqual(['ittracks-backup-2030-01-02T00-00-00Z.db', 'ittracks-backup-2030-01-03T00-00-00Z.db', 'notes.txt']);
	});
	it('a folder that is gone is not made again, and the line says so', async () => {
		const folder = join(dir, 'usb');
		mkdirSync(folder);
		await changePlan({ folder }, {}, here);
		rmSync(folder, { recursive: true });
		const r = await runBackup(new Date('2030-02-01T00:00:00Z'));
		expect(r.error).toMatch(/not there/);
		expect(existsSync(folder)).toBe(false);
		expect(getBackupState()).toMatchObject({ ok: { folder }, failed: { folder, at: '2030-02-01T00:00:00.000Z' } });
	});
	it('back up now doesn’t make a folder that held copies either; once it is back, it clears the failure', async () => {
		expect((await backupNow(here)).error).toMatch(/not there/);
		expect(existsSync(getPlan().folder)).toBe(false);
		mkdirSync(getPlan().folder);
		expect((await backupNow(here)).error).toBe('');
		expect(getBackupState().failed).toBeUndefined();
	});
	it('the default folder beside the database is made: a new install has none yet', async () => {
		const backupsDir = join(dir, 'fresh-install', 'backups');
		setConfigForTests({ ...getConfig(), backupsDir });
		try {
			await changePlan({ folder: backupsDir }, {}, here);
			rmSync(backupsDir, { recursive: true });
			const r = await runBackup(new Date('2030-03-01T00:00:00Z'));
			expect(r.error).toBe('');
			expect(readdirSync(backupsDir)).toEqual(['ittracks-backup-2030-03-01T00-00-00Z.db']);
		} finally {
			setConfigForTests(null);
		}
	});
	it('back up now makes a new folder, with copies off', async () => {
		const folder = join(dir, 'before-update');
		await changePlan({ every: 0 }, {}, here);
		await changePlan({ folder }, {}, here);
		const made = (await backupNow(here)).state.ok!;
		expect(made.folder).toBe(folder);
		// Made by hand, and listed as one.
		expect(made.file).toMatch(/^ittracks-copy-/);
	});
});

describe('the folder', () => {
	it('inside a container, only a mounted folder outlives a rebuild', () => {
		const mounts = ['22 1 0:21 / / rw - overlay overlay rw', '23 22 8:1 /srv/data /data rw - ext4 /dev/sda1 rw', '24 22 8:2 / /mnt/my\\040drive rw - ext4 /dev/sdb1 rw'].join('\n');
		expect(mountOf('/data/backups', mounts)).toBe('/data');
		expect(mountOf('/mnt/my drive/x', mounts)).toBe('/mnt/my drive');
		expect(mountOf('/database', mounts)).toBe('/');
		expect(folderProblem('/app/backups', { container: true, mounts: () => mounts })).toMatch(/inside the app’s container/);
	});
	it('a folder the web server hands out is refused', () => {
		expect(folderProblem(join(process.cwd(), 'build', 'client'), here)).toMatch(/served to the web/);
	});
});

describe('Settings › Backups lists the copies', () => {
	it('automatic ones in the plan’s folder and the ones before a restore in the backups folder, newest first, by name only', async () => {
		const backupsDir = join(dir, 'app-backups');
		setConfigForTests({ ...getConfig(), backupsDir });
		try {
			const folder = join(dir, 'listed');
			mkdirSync(folder);
			await changePlan({ folder }, {}, here);
			await runBackup(new Date('2031-01-02T09:00:00Z'));
			await keepBeforeRestore(new Date('2031-01-03T10:00:00Z'));
			writeFileSync(join(folder, 'ittracks-backup-2031-01-04T00-00-00Z.db.partial'), 'cut short');
			writeFileSync(join(folder, 'notes.txt'), 'mine');
			const copies = listCopies();
			expect(copies.map((c) => [c.file, c.kind, c.at])).toEqual([
				['ittracks-before-restore-2031-01-03T10-00-00Z.db', 'before-restore', '2031-01-03T10:00:00Z'],
				['ittracks-backup-2031-01-02T09-00-00Z.db', 'automatic', '2031-01-02T09:00:00Z']
			]);
			expect(copies.every((c) => c.bytes > 0)).toBe(true);
			expect(copyPath('ittracks-before-restore-2031-01-03T10-00-00Z.db')).toBe(join(backupsDir, 'ittracks-before-restore-2031-01-03T10-00-00Z.db'));
			// Only names the listing holds: never a path, a partial copy or another file.
			expect(copyPath('../ittracks-backup-2031-01-02T09-00-00Z.db')).toBeNull();
			expect(copyPath('ittracks-backup-2031-01-04T00-00-00Z.db.partial')).toBeNull();
			expect(copyPath('notes.txt')).toBeNull();
			expect(copyPath('ittracks-backup-2031-01-09T00-00-00Z.db')).toBeNull();
		} finally {
			setConfigForTests(null);
		}
	});
	it('a folder that can’t be read (its drive not connected) lists nothing', async () => {
		const folder = join(dir, 'drive');
		await changePlan({ folder }, {}, here);
		rmSync(folder, { recursive: true });
		expect(listCopies().filter((c) => c.kind === 'automatic')).toEqual([]);
	});
});
