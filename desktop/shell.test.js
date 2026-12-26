// The shell's pure parts: identity, paths, the location check, ports, shell.json, the server's
// config, the quit constants, dialogs, the menu and the small formats (autostart entry, log line,
// discovery file, toast arguments). Electron itself is not loaded; a stub stands in where a module
// imports it.
import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { channelOf, IDENTITY } from './identity.js';
import { checkLocation, NETWORK_FS, resolvePaths } from './paths.js';
import { choosePort, offsetOf } from './ports.js';
import { readShellConfig, samePath, WINDOW_MIN } from './shell-config.js';
import { desktopServerConfig, serverEnv } from './server-config.js';
import { EXIT, QUIT } from './server-host.js';
import { BUTTONS, FATAL, erasedNotice, eraseConfirm, fatalDialog, newestCopy, restoreConfirm } from './dialogs.js';
import { beforeRestoreName, restoreFiles, nodeFs } from './restore.js';
import { eraseFiles, isCopy, nodeEraseFs } from './erase.js';
import { menuRows, toTemplate } from './menu.js';
import { autostartEntry, BETA_1_ID, HIDDEN_ARG, moveLoginItem } from './login-item.js';
import { logLine, openLog } from './log.js';
import { discoveryJson, removeDiscovery, writeDiscovery } from './discovery.js';
import { mountTypeOf } from './location-probe.js';
import { isOwnDownload } from './session.js';
import { EXIT as PROTOCOL_EXIT, QUIT as PROTOCOL_QUIT } from '../src/lib/host/protocol';
import { loadServerConfig } from '../src/lib/server/config-schema';
import { readCopyName } from '../src/lib/backups';

vi.mock('electron', () => ({ app: {}, Notification: { handleActivation: () => {}, isSupported: () => false }, BrowserWindow: class {}, Menu: {}, Tray: class {}, nativeImage: {}, nativeTheme: {}, screen: {}, shell: {} }));
const { activationArgs, readActivation, toastXml } = await import('./notify.js');
const { trayRows } = await import('./tray.js');
const { visibleBounds } = await import('./window.js');

const temp = () => mkdtempSync(join(tmpdir(), 'ittracks-shell-'));

describe('identity', () => {
	it('an unmarked build is dev, so it never opens the installed app’s data', () => {
		expect(channelOf({})).toBe('dev');
		expect(channelOf(null)).toBe('dev');
		expect(channelOf({ ittracksChannel: 'release' })).toBe('release');
		expect(channelOf({ ittracksChannel: 'beta' })).toBe('dev');
	});
	it('release and dev share no folder, id, discovery file or port', () => {
		const [r, d] = [IDENTITY.release, IDENTITY.dev];
		for (const k of /** @type {const} */ (['dir', 'appId', 'toastClsid', 'discovery'])) expect(r[k]).not.toBe(d[k]);
		expect(r.ports[1] < d.ports[0] || d.ports[1] < r.ports[0]).toBe(true);
		expect(r.dataRoot).toBe(false);
		for (const id of Object.values(IDENTITY)) expect(id.toastClsid).toMatch(/^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/);
	});
});

describe('paths', () => {
	it('macOS keeps everything in Application Support, logs in Library/Logs', () => {
		expect(resolvePaths('darwin', {}, '/Users/a')).toEqual({
			profile: '/Users/a/Library/Application Support/ittracks',
			config: '/Users/a/Library/Application Support/ittracks/shell.json',
			data: '/Users/a/Library/Application Support/ittracks/data',
			logs: '/Users/a/Library/Logs/ittracks',
			discovery: '/Users/a/.ittracks/desktop.json'
		});
	});
	it('Windows uses the local, non-roaming folder', () => {
		const p = resolvePaths('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'C:\\Users\\a', { channel: 'dev' });
		expect(p.data).toBe('C:\\Users\\a\\AppData\\Local\\ittracks-dev\\data');
		expect(p.discovery).toBe('C:\\Users\\a\\.ittracks\\desktop-dev.json');
	});
	it('Linux follows XDG, and a chosen data folder wins', () => {
		const p = resolvePaths('linux', { XDG_DATA_HOME: '/d', ITTRACKS_HOME: '/h' }, '/home/a', { dataDir: '/mnt/mine' });
		expect(p).toMatchObject({ profile: '/home/a/.config/ittracks', data: '/mnt/mine', logs: '/home/a/.local/state/ittracks/logs', discovery: '/h/desktop.json' });
		expect(resolvePaths('linux', { XDG_DATA_HOME: '/d' }, '/home/a').data).toBe('/d/ittracks');
	});
	it('--data-root puts everything under one folder, for dev and e2e builds only', () => {
		expect(resolvePaths('linux', {}, '/home/a', { channel: 'e2e', dataRoot: '/t' })).toEqual({ profile: '/t/profile', config: '/t/profile/shell.json', data: '/t/data', logs: '/t/logs', discovery: '/t/desktop-dev.json' });
		expect(resolvePaths('linux', {}, '/home/a', { channel: 'release', dataRoot: '/t' }).data).toBe('/home/a/.local/share/ittracks');
	});
});

describe('the data folder’s location', () => {
	const probe = (/** @type {Partial<import('./paths.js').LocationProbe>} */ o = {}) => ({ exists: () => false, statfsType: async () => null, macMountIsLocal: async () => null, winDriveIsRemote: async () => null, ...o });
	it('refuses iCloud Drive, a cloud storage provider and OneDrive', async () => {
		expect(await checkLocation('darwin', '/Users/a/Library/Mobile Documents/com~apple~CloudDocs/x', { home: '/Users/a', env: {}, probe: probe() })).toEqual({ ok: false, why: 'sync-root', name: 'iCloud Drive' });
		expect(await checkLocation('darwin', '/Users/a/Library/CloudStorage/Dropbox-Personal/x', { home: '/Users/a', env: {}, probe: probe() })).toMatchObject({ ok: false, name: 'Dropbox' });
		expect(await checkLocation('win32', 'C:\\Users\\a\\OneDrive\\x', { home: 'C:\\Users\\a', env: { OneDrive: 'C:\\Users\\a\\OneDrive' }, probe: probe() })).toMatchObject({ ok: false, name: 'OneDrive' });
	});
	it('refuses a folder under a sync app’s marker, and a network drive', async () => {
		const marked = probe({ exists: (p) => p === '/home/a/Sync/.stfolder' });
		expect(await checkLocation('linux', '/home/a/Sync/ittracks', { home: '/home/a', env: {}, probe: marked })).toEqual({ ok: false, why: 'sync-root', name: 'Syncthing' });
		expect(await checkLocation('win32', '\\\\server\\share\\x', { home: 'C:\\Users\\a', env: {}, probe: probe() })).toMatchObject({ ok: false, why: 'network' });
		const nfs = probe({ exists: (p) => p === '/mnt', statfsType: async () => [...NETWORK_FS][0] });
		expect(await checkLocation('linux', '/mnt/x/y', { home: '/home/a', env: {}, probe: nfs })).toMatchObject({ ok: false, why: 'network' });
	});
	it('allows a local folder, and any folder it can’t tell about', async () => {
		expect(await checkLocation('linux', '/home/a/.local/share/ittracks', { home: '/home/a', env: {}, probe: probe({ statfsType: async () => 0xef53 }) })).toEqual({ ok: true });
		expect(await checkLocation('darwin', '/Users/a/x', { home: '/Users/a', env: {}, probe: probe() })).toEqual({ ok: true });
	});
	it('reads the mount type of the deepest mount point', () => {
		const out = '/dev/disk3s1 on / (apfs, local, journaled)\n//u@nas/share on /Volumes/share (smbfs, nodev, nosuid)\n';
		expect(mountTypeOf(out, '/Volumes/share/ittracks')).toBe('smbfs');
		expect(mountTypeOf(out, '/Volumes/shared')).toBe('apfs');
		expect(mountTypeOf(out, '/Users/a')).toBe('apfs');
	});
});

describe('ports', () => {
	const free = (/** @type {number[]} */ taken) => async (/** @type {number} */ p) => !taken.includes(p);
	it('keeps the saved port while it is free', async () => {
		expect(await choosePort({ saved: 28720, range: [28710, 28759], installId: 'x', isFree: free([]) })).toEqual({ port: 28720, save: false, fallbackFrom: null });
	});
	it('a first launch starts from the install’s own offset, and saves its pick', async () => {
		const c = await choosePort({ saved: null, range: [28710, 28759], installId: 'abc', isFree: free([]) });
		expect(c).toEqual({ port: 28710 + offsetOf('abc', 50), save: true, fallbackFrom: null });
	});
	it('a taken saved port falls back for this launch only, to the next one up', async () => {
		expect(await choosePort({ saved: 28720, range: [28710, 28759], installId: 'x', isFree: free([28720, 28721]) })).toEqual({ port: 28722, save: false, fallbackFrom: 28720 });
		expect(await choosePort({ saved: 28759, range: [28710, 28759], installId: 'x', isFree: free([28759]) })).toMatchObject({ port: 28710 });
	});
	it('skips ports that just failed to listen; null when none is left', async () => {
		expect(await choosePort({ saved: 28710, range: [28710, 28711], installId: 'x', isFree: free([]), skip: [28710] })).toMatchObject({ port: 28711 });
		expect(await choosePort({ saved: null, range: [28710, 28711], installId: 'x', isFree: free([28710, 28711]) })).toBeNull();
	});
});

describe('shell.json', () => {
	it('a missing or damaged file gives the defaults, with a new install id', () => {
		for (const text of [null, '{', '[]', '"x"']) {
			const c = readShellConfig(text);
			expect(c).toMatchObject({ fmt: 1, port: null, dataDir: null, lastPath: '/', closeHintShown: false, remindersAsked: false, window: { width: 1100, height: 780 } });
			expect(c.installId).toMatch(/^[\w-]{8,64}$/);
		}
	});
	it('checks each field on its own', () => {
		const c = readShellConfig(JSON.stringify({ installId: 'keep-this-id', port: 80, window: { width: 10, height: 'x', x: 5.4, maximized: 'yes' }, lastPath: '//evil.example/', remindersAsked: true }));
		expect(c).toMatchObject({ installId: 'keep-this-id', port: null, lastPath: '/', remindersAsked: true, window: { width: WINDOW_MIN.width, height: 780, x: 5, maximized: false } });
		expect(readShellConfig('{"port": 28711}').port).toBe(28711);
	});
	it('keeps the last version that started, only when whole', () => {
		expect(readShellConfig('{"lastGood": {"version": "1.0.0-beta.1", "schema": 24}}').lastGood).toEqual({ version: '1.0.0-beta.1', schema: 24 });
		for (const bad of ['"1.0.0"', '{"version": "1.0.0"}', '{"version": 1, "schema": 2}', '{"version": "1.0.0", "schema": 2.5}']) expect(readShellConfig(`{"lastGood": ${bad}}`).lastGood).toBeNull();
		expect(readShellConfig(null).lastGood).toBeNull();
	});
	it('keeps a version whose install was undone, only when it looks like a version', () => {
		expect(readShellConfig('{"updateFailed": "1.0.0-beta.3"}').updateFailed).toBe('1.0.0-beta.3');
		for (const bad of ['3', '""', '"../x y"', 'null']) expect(readShellConfig(`{"updateFailed": ${bad}}`).updateFailed).toBeNull();
	});
	it('only same-origin paths are kept', () => {
		expect(samePath('/settings#reminders')).toBe('/settings#reminders');
		for (const bad of ['//x', 'http://x/', '/\\x', '/a\nb', 7, null]) expect(samePath(bad)).toBe('/');
	});
});

describe('the server’s config, as the shell builds it', () => {
	const paths = resolvePaths('linux', {}, '/home/a');
	const config = desktopServerConfig({ paths, port: 28711, migrationsDir: '/app/drizzle', sessionHash: 'a'.repeat(64), proof: 'p'.repeat(43), checkIntegrity: false, os: 'linux' });
	it('passes the server’s own schema', () => {
		const env = serverEnv(config, { HOME: '/home/a', SECRET: 'x', PATH: '/bin' });
		expect(loadServerConfig(env)).toMatchObject({ preset: 'desktop', dbPath: '/home/a/.local/share/ittracks/ittracks.db', origin: 'http://127.0.0.1:28711', allowedHosts: ['127.0.0.1:28711', 'localhost:28711'], notify: 'host', auth: { mode: 'local' }, mcpDiscovery: { file: '/home/a/.ittracks/desktop.json' } });
	});
	it('the shell’s own environment is never passed on, only the OS variables', () => {
		const env = serverEnv(config, { HOME: '/home/a', SECRET: 'x', PATH: '/bin', TZ: 'Europe/Berlin' });
		expect(Object.keys(env).sort()).toEqual(['BODY_SIZE_LIMIT', 'HOME', 'ITTRACKS_CONFIG', 'NODE_ENV', 'ORIGIN', 'TZ', 'UV_THREADPOOL_SIZE']);
		expect(env.ORIGIN).toBe(config.origin);
	});
	it('the quit timing and exit codes match the protocol’s', () => {
		expect(QUIT).toEqual(PROTOCOL_QUIT);
		expect(EXIT).toEqual(PROTOCOL_EXIT);
	});
});

describe('dialogs', () => {
	it('every row names known buttons, and Quit comes last', () => {
		for (const row of Object.values(FATAL)) for (const a of row.actions) expect(Object.keys(BUTTONS)).toContain(a);
		const d = fatalDialog({ stage: 'open', code: 'damaged', message: 'SQLITE_NOTADB' }, { newest: '2026-12-01' });
		expect(d.actions).toEqual(['restore', 'showData', 'quit']);
		expect(d.buttons.at(-1)).toBe('Quit');
		expect(d.detail).toContain('The newest copy of your data is from 2026-12-01.');
		expect(d.detail).toContain('(open, damaged)');
	});
	it('falls back from stage/code to stage to the general row', () => {
		expect(fatalDialog({ stage: 'migrate', code: 'failed' }).title).toBe(FATAL['migrate/*'].title);
		expect(fatalDialog({ stage: 'nowhere' }).title).toBe(FATAL['*'].title);
		expect(fatalDialog({ stage: 'native', code: 'blocked' }).actions).toEqual(['quit']);
	});
	it('after an update, a stop this version may cause offers the version that worked', () => {
		const d = fatalDialog({ stage: 'boot', code: 'error' }, { lastGood: '1.0.0-beta.1' });
		expect(d.actions).toEqual(['retry', 'showLogs', 'report', 'previous', 'quit']);
		expect(d.detail).toContain('Version 1.0.0-beta.1 worked with this data, and you can install it again.');
		expect(fatalDialog({ stage: 'crashed' }, { lastGood: '1.0.0-beta.1' }).actions).toContain('previous');
		// Not where the cause is outside the app.
		for (const [stage, code] of [['lock', 'held'], ['port', ''], ['location', 'network'], ['data', 'EACCES'], ['open', 'disk-full']])
			expect(fatalDialog({ stage, code }, { lastGood: '1.0.0-beta.1' }).actions).not.toContain('previous');
		expect(fatalDialog({ stage: 'boot' }).actions).not.toContain('previous');
	});
	it('data from a newer version offers the newest version, or the copy from before that update', () => {
		expect(fatalDialog({ stage: 'open', code: 'newer-data' }).actions).toEqual(['download', 'restore', 'quit']);
	});
	it('the newest copy is found by the moment in its name, of every kind', () => {
		expect(newestCopy(['notes.txt', 'ittracks-backup-2026-11-30T08-00-00Z.db', 'ittracks-s0021-to-s0022-2026-12-01T09-00-00Z.db', 'ittracks-before-restore-2026-11-29T00-00-00Z.db', 'ittracks-backup-2026-12-02T00-00-00Z.db.partial'])).toEqual({ file: 'ittracks-s0021-to-s0022-2026-12-01T09-00-00Z.db', day: '2026-12-01' });
		expect(newestCopy([])).toBeNull();
	});
	it('the restore question names the copy’s day and cancels by default on Escape', () => {
		expect(restoreConfirm('2026-12-01')).toMatchObject({ message: 'Put back the copy from 2026-12-01?', defaultId: 0, cancelId: 1 });
	});
});

describe('putting a copy back', () => {
	const sqlite = (/** @type {string} */ p, /** @type {string} */ tag) => writeFileSync(p, `SQLite format 3\0${tag}`);
	const now = new Date('2026-12-03T10:00:00Z');
	it('keeps the data as it was under the name the Backups list shows, then puts the copy in place', () => {
		const dir = temp();
		try {
			const db = join(dir, 'ittracks.db');
			sqlite(db, 'now');
			writeFileSync(`${db}-wal`, 'wal');
			mkdirSync(join(dir, 'backups'));
			sqlite(join(dir, 'backups', 'ittracks-backup-2026-12-01T00-00-00Z.db'), 'old');
			const { kept } = restoreFiles({ dbPath: db, backupsDir: join(dir, 'backups'), source: join(dir, 'backups', 'ittracks-backup-2026-12-01T00-00-00Z.db'), now });
			expect(kept).toBe(join(dir, 'backups', beforeRestoreName(now)));
			expect(readCopyName(beforeRestoreName(now))).toEqual({ kind: 'before-restore', at: '2026-12-03T10:00:00Z' });
			expect(readFileSync(db, 'latin1')).toContain('old');
			expect(readFileSync(/** @type {string} */ (kept), 'latin1')).toContain('now');
			expect(readFileSync(`${kept}-wal`, 'utf8')).toBe('wal');
			expect(existsSync(`${db}-wal`) || existsSync(`${db}.partial`)).toBe(false);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it('refuses a file that is not a database, changing nothing', () => {
		const dir = temp();
		try {
			const db = join(dir, 'ittracks.db');
			sqlite(db, 'now');
			writeFileSync(join(dir, 'notes.txt'), 'hello');
			expect(() => restoreFiles({ dbPath: db, backupsDir: join(dir, 'backups'), source: join(dir, 'notes.txt'), now })).toThrow(/isn't an ittracks backup/);
			expect(readdirSync(dir).sort()).toEqual(['ittracks.db', 'notes.txt']);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it('if the last step fails, the data as it was goes back in place', () => {
		const dir = temp();
		try {
			const db = join(dir, 'ittracks.db');
			sqlite(db, 'now');
			sqlite(join(dir, 'copy.db'), 'old');
			const fs = { ...nodeFs, rename: (/** @type {string} */ a, /** @type {string} */ b) => (a.endsWith('.partial') ? (() => { throw new Error('disk gone'); })() : nodeFs.rename(a, b)) };
			expect(() => restoreFiles({ dbPath: db, backupsDir: join(dir, 'backups'), source: join(dir, 'copy.db'), now, fs })).toThrow('disk gone');
			expect(readFileSync(db, 'latin1')).toContain('now');
			expect(existsSync(`${db}.partial`)).toBe(false);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('deleting all data', () => {
	const touch = (/** @type {string} */ p) => (mkdirSync(join(p, '..'), { recursive: true }), writeFileSync(p, 'x'));
	it('removes the database, every copy, the logs and shell.json, and the folders they leave empty', () => {
		const dir = temp();
		try {
			const data = join(dir, 'data');
			const backups = join(data, 'backups');
			const logs = join(dir, 'logs');
			for (const f of ['ittracks.db', 'ittracks.db-wal', 'ittracks.db-shm', 'ittracks.db.lock']) touch(join(data, f));
			for (const f of ['ittracks-backup-2026-12-01T00-00-00Z.db', 'ittracks-before-restore-2026-12-02T00-00-00Z.db', 'ittracks-before-restore-2026-12-02T00-00-00Z.db-wal', 'ittracks-backup-2026-12-03T00-00-00Z.db.partial']) touch(join(backups, f));
			for (const f of ['ittracks-s0021-to-s0022-2026-12-01T09-00-00Z.db', 'last.json']) touch(join(backups, 'pre-update', f));
			for (const f of ['main.log', 'main.1.log', 'server.log']) touch(join(logs, f));
			touch(join(dir, 'shell.json'));
			touch(join(dir, 'Cookies'));
			expect(eraseFiles({ data, copies: [backups], logs, files: [join(dir, 'shell.json')] })).toEqual({ left: [] });
			expect(readdirSync(dir)).toEqual(['Cookies']);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it('in a folder the person chose, only ittracks’s own files go, and the folder stays', () => {
		const dir = temp();
		try {
			const data = join(dir, 'Documents');
			const drive = join(dir, 'drive');
			touch(join(data, 'ittracks.db'));
			touch(join(data, 'taxes.db'));
			touch(join(drive, 'ittracks-backup-2026-12-01T00-00-00Z.db'));
			touch(join(drive, 'photos.zip'));
			expect(eraseFiles({ data, copies: [join(data, 'backups'), drive], logs: join(dir, 'logs') }).left).toEqual([]);
			expect(readdirSync(data)).toEqual(['taxes.db']);
			expect(readdirSync(drive)).toEqual(['photos.zip']);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it('names a file it could not remove, and carries on with the rest', () => {
		const dir = temp();
		try {
			const data = join(dir, 'data');
			touch(join(data, 'ittracks.db'));
			touch(join(data, 'ittracks.db-wal'));
			const fs = { ...nodeEraseFs, remove: (/** @type {string} */ p) => (p.endsWith('ittracks.db') ? (() => { throw new Error('in use'); })() : nodeEraseFs.remove(p)) };
			expect(eraseFiles({ data, copies: [join(data, 'backups')], logs: join(dir, 'logs'), fs })).toEqual({ left: [join(data, 'ittracks.db')] });
			expect(readdirSync(data)).toEqual(['ittracks.db']);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it('knows a copy by its name', () => {
		for (const n of ['ittracks-backup-2026-12-01T00-00-00Z.db', 'ittracks-before-restore-2026-12-02T00-00-00Z.db-shm', 'ittracks-s0021-to-s0022-2026-12-01T09-00-00Z.db.partial']) expect(isCopy(n)).toBe(true);
		for (const n of ['ittracks.db', 'my-ittracks-backup.db', 'ittracks-notes.txt', 'ittracks-.db']) expect(isCopy(n)).toBe(false);
	});
	it('asks with Cancel as the default, and names a chosen backups folder', () => {
		expect(eraseConfirm([])).toMatchObject({ buttons: ['Delete everything', 'Cancel'], defaultId: 1, cancelId: 1 });
		expect(eraseConfirm(['/Volumes/Backup']).detail).toContain('The automatic copies in /Volumes/Backup are deleted too. Other files there stay.');
		expect(erasedNotice(['/x/ittracks.db']).detail).toContain('/x/ittracks.db');
		expect(erasedNotice([]).message).toBe('Your ittracks data is deleted');
	});
});

describe('the menu', () => {
	it('a Mac gets the app and Window menus; developer tools only where the identity allows', () => {
		const labels = (/** @type {import('./menu.js').MenuRow[]} */ rows) => rows.map((r) => r.label);
		expect(labels(menuRows({ os: 'darwin', productName: 'ittracks', devTools: false }))).toEqual(['ittracks', 'File', 'Edit', 'View', 'Window', 'Help']);
		expect(labels(menuRows({ os: 'win32', productName: 'ittracks', devTools: false }))).toEqual(['File', 'Edit', 'View', 'Help']);
		const view = (/** @type {boolean} */ devTools) => menuRows({ os: 'linux', productName: 'x', devTools }).find((r) => r.label === 'View')?.submenu?.map((r) => r.role);
		expect(view(false)).not.toContain('toggleDevTools');
		expect(view(true)).toContain('toggleDevTools');
	});
	it('each action becomes a click that runs it', () => {
		/** @type {string[]} */
		const ran = [];
		const template = toTemplate(menuRows({ os: 'linux', productName: 'x', devTools: false }), (a) => void ran.push(a));
		const file = /** @type {Electron.MenuItemConstructorOptions[]} */ (template[0].submenu);
		for (const item of file) item.click?.(/** @type {any} */ ({}), /** @type {any} */ (undefined), /** @type {any} */ ({}));
		expect(ran).toEqual(['showData', 'showLogs', 'restore']);
	});
});

describe('small formats', () => {
	it('the autostart entry quotes its command and starts hidden', () => {
		expect(autostartEntry({ name: 'ittracks', exec: '/opt/it "tracks"/run' })).toContain('Exec="/opt/it \\"tracks\\"/run" --hidden');
	});
	it('Start at login set by 1.0.0-beta.1 on Windows moves to this app id, as it was in Task Manager', () => {
		const run = (/** @type {{ name: string, enabled: boolean }[]} */ launchItems) => {
			const setLoginItemSettings = vi.fn();
			moveLoginItem({ getLoginItemSettings: () => /** @type {any} */ ({ launchItems }), setLoginItemSettings });
			return setLoginItemSettings.mock.calls.map(([s]) => s);
		};
		expect(run([{ name: BETA_1_ID, enabled: false }])).toEqual([{ openAtLogin: true, enabled: false, args: [HIDDEN_ARG] }, { openAtLogin: false, name: BETA_1_ID }]);
		expect(run([{ name: IDENTITY.release.appId, enabled: true }])).toEqual([]);
	});
	it('log lines hide the home folder, and the file rolls over', () => {
		expect(logLine('opened /home/a/x', '/home/a', new Date('2026-12-03T00:00:00Z'))).toBe('2026-12-03T00:00:00.000Z opened ~/x\n');
		const dir = temp();
		try {
			const log = openLog(join(dir, 'main.log'), { home: '/home/a', maxBytes: 100 });
			for (let i = 0; i < 5; i++) log(`line ${i} ${'x'.repeat(30)}`);
			expect(readdirSync(dir).sort()).toEqual(['main.1.log', 'main.log']);
			expect(statSync(join(dir, 'main.log')).size).toBeLessThanOrEqual(100);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it('the discovery file is the script’s format, readable by this user only, and goes at quit', () => {
		expect(JSON.parse(discoveryJson({ origin: 'http://127.0.0.1:28711', app: 'ittracks', pid: 7, proof: 'p' }))).toEqual({ fmt: 1, url: 'http://127.0.0.1:28711', app: 'ittracks', pid: 7, proof: 'p' });
		const dir = temp();
		try {
			const file = join(dir, 'home', 'desktop.json');
			writeDiscovery(file, { origin: 'http://127.0.0.1:1', app: 'x', pid: 1, proof: 'p' });
			if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
			removeDiscovery(file);
			expect(existsSync(file)).toBe(false);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	it('downloads only from the app’s pages', () => {
		const o = 'http://127.0.0.1:28711';
		expect(isOwnDownload(`${o}/settings/copies/x.db`, o)).toBe(true);
		expect(isOwnDownload(`blob:${o}/1234`, o)).toBe(true);
		expect(isOwnDownload('https://example.com/x', o)).toBe(false);
		expect(isOwnDownload(`${o}.evil.example/x`, o)).toBe(false);
		expect(isOwnDownload(`${o}/x`, null)).toBe(false);
	});
	it('a Windows toast carries its own action, and only same-origin paths come back', () => {
		const msg = { title: 'Walk <5 min>', body: 'Due & ready', url: '/', occurrenceId: 'o1', actions: [{ action: 'done', title: 'Done' }] };
		const xml = toastXml(msg);
		expect(xml).toContain('<text>Walk &lt;5 min&gt;</text><text>Due &amp; ready</text>');
		expect(xml).toContain(`arguments="${activationArgs({ url: '/', occ: 'o1', act: 'done' }).replace(/&/g, '&amp;')}"`);
		expect(readActivation(activationArgs({ url: '/log/o1?quick', occ: 'o1', act: 'done' }))).toEqual({ url: '/log/o1?quick', occ: 'o1', act: 'done' });
		expect(readActivation('url=%2F%2Fevil.example').url).toBe('/');
		expect(toastXml({ title: 't', body: 'b', url: '/' })).not.toContain('<actions>');
	});
	it('the tray says why the app is still running', () => {
		expect(trayRows('ittracks', ['reminders']).map((r) => r.label ?? r.type)).toEqual(['Open ittracks', 'Reminders are on', 'separator', 'Quit ittracks']);
	});
	it('a window saved on a screen that is gone opens centred', () => {
		const screens = [{ x: 0, y: 0, width: 1440, height: 900 }];
		expect(visibleBounds({ x: 100, y: 100, width: 1100, height: 780, maximized: false, fullScreen: false }, screens)).toEqual({ x: 100, y: 100, width: 1100, height: 780 });
		expect(visibleBounds({ x: 3000, y: 100, width: 1100, height: 780, maximized: false, fullScreen: false }, screens)).toEqual({ width: 1100, height: 780 });
	});
});
