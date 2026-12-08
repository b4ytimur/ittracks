// The updater as data and a fake electron-updater: what each OS does, what is asked, and that
// nothing downloads, installs or asks twice by itself.
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createUpdater, isPrerelease, rolledBackNotice, UPDATE_TIMING, updatePolicy, updateQuestion } from './updater.js';

/** A stand-in for electron-updater's autoUpdater. */
function fakeAutoUpdater() {
	const au = Object.assign(new EventEmitter(), {
		autoDownload: true,
		autoInstallOnAppQuit: true,
		allowDowngrade: true,
		allowPrerelease: false,
		logger: /** @type {unknown} */ (null),
		/** The version last offered, which a download brings. */
		offered: '',
		checkForUpdates: vi.fn(async () => null),
		downloadUpdate: vi.fn(async () => {
			au.emit('update-downloaded', { version: au.offered });
			return [];
		}),
		quitAndInstall: vi.fn()
	});
	return au;
}

/** A check that found `version`, and a turn of the event loop for the questions. @param {ReturnType<typeof fakeAutoUpdater>} au @param {string} version */
async function offer(au, version) {
	au.offered = version;
	au.emit('update-available', { version });
	await new Promise((r) => setTimeout(r, 0));
}

/** @param {'install' | 'notify' | ((v: string) => 'install' | 'notify')} policy @param {number[]} answers the buttons pressed, in order @param {() => boolean} [isOn] */
function setup(policy, answers, version = '1.0.0-beta.1', isOn = undefined) {
	const autoUpdater = fakeAutoUpdater();
	/** @type {{ message: string }[]} */
	const asked = [];
	const openDownload = vi.fn();
	const restart = vi.fn();
	const updater = createUpdater({
		autoUpdater: /** @type {any} */ (autoUpdater),
		policy,
		version,
		productName: 'ittracks',
		ask: async (q) => (asked.push(q), answers.shift() ?? 1),
		openDownload,
		restart,
		log: () => {},
		isOn
	});
	return { autoUpdater, asked, openDownload, restart, updater };
}

describe('the updater', () => {
	it('Windows installs, a Mac installs where it can replace its bundle, Linux only says an update exists', () => {
		expect(updatePolicy('win32')).toBe('install');
		expect(updatePolicy('darwin', { canSwap: true })).toBe('install');
		expect(updatePolicy('darwin', { canSwap: false })).toBe('notify');
		expect(updatePolicy('darwin')).toBe('notify');
		expect(updatePolicy('linux', { canSwap: true })).toBe('notify');
		expect(updatePolicy('freebsd')).toBeNull();
	});
	it('a policy per version: one whose install was undone is only offered as a download', async () => {
		const { autoUpdater, asked, openDownload } = setup((v) => (v === '1.0.0-beta.2' ? 'notify' : 'install'), [0, 0, 1]);
		await offer(autoUpdater, '1.0.0-beta.2');
		expect(openDownload).toHaveBeenCalledWith('1.0.0-beta.2');
		expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
		await offer(autoUpdater, '1.0.0-beta.3');
		expect(autoUpdater.downloadUpdate).toHaveBeenCalledOnce();
		expect(asked.map((q) => q.buttons[0])).toEqual(['Open download page', 'Download', 'Restart now']);
	});
	it('after an undone update: what went back, to which version, and the way to the download', () => {
		expect(rolledBackNotice({ productName: 'ittracks', version: '1.0.0-beta.3', current: '1.0.0-beta.2' })).toMatchObject({
			message: "ittracks 1.0.0-beta.3 didn't install",
			detail: expect.stringContaining('went back to 1.0.0-beta.2'),
			buttons: ['Open download page', 'OK'],
			cancelId: 1
		});
	});
	it('nothing downloads, installs or goes back a version by itself; a prerelease sees prereleases', () => {
		const { autoUpdater } = setup('install', []);
		expect(autoUpdater).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: false, allowDowngrade: false, allowPrerelease: true });
		expect(setup('install', [], '1.0.0').autoUpdater.allowPrerelease).toBe(false);
		expect([isPrerelease('1.0.0-beta.3'), isPrerelease('1.2.0')]).toEqual([true, false]);
	});
	it('the questions: Download or Later on Windows, the download page elsewhere, Escape is Later', () => {
		const o = { productName: 'ittracks', version: '1.0.0-beta.2' };
		expect(updateQuestion('available', 'install', o)).toMatchObject({ message: 'ittracks 1.0.0-beta.2 is available', buttons: ['Download', 'Later'], cancelId: 1 });
		expect(updateQuestion('available', 'notify', o)).toMatchObject({ buttons: ['Open download page', 'Later'], cancelId: 1 });
		expect(updateQuestion('downloaded', 'install', o)).toMatchObject({ message: 'ittracks 1.0.0-beta.2 is ready to install', buttons: ['Restart now', 'When I quit'], cancelId: 1 });
	});
	it('notify: Open download page opens the release; nothing downloads', async () => {
		const { autoUpdater, openDownload } = setup('notify', [0]);
		await offer(autoUpdater, '1.0.0-beta.2');
		expect(openDownload).toHaveBeenCalledWith('1.0.0-beta.2');
		expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
	});
	it('install: Download, then When I quit, leaves it pending for the quit; Restart now quits the normal way', async () => {
		const later = setup('install', [0, 1]);
		await offer(later.autoUpdater, '1.0.0-beta.2');
		expect(later.autoUpdater.downloadUpdate).toHaveBeenCalledOnce();
		expect(later.updater.pending()).toBe('1.0.0-beta.2');
		expect(later.restart).not.toHaveBeenCalled();
		expect(later.autoUpdater.quitAndInstall).not.toHaveBeenCalled();
		later.updater.install();
		expect(later.autoUpdater.quitAndInstall).toHaveBeenCalledWith(true, true);

		const now = setup('install', [0, 0]);
		await offer(now.autoUpdater, '1.0.0-beta.2');
		expect(now.restart).toHaveBeenCalledOnce();
		expect(now.autoUpdater.quitAndInstall).not.toHaveBeenCalled();
	});
	it('Later is remembered for the run, and a downloaded update is not offered again', async () => {
		const { autoUpdater, asked } = setup('install', [1, 0, 1]);
		await offer(autoUpdater, '1.0.0-beta.2');
		await offer(autoUpdater, '1.0.0-beta.2');
		expect(asked).toHaveLength(1);
		await offer(autoUpdater, '1.0.0-beta.3');
		await offer(autoUpdater, '1.0.0-beta.4');
		expect(asked.map((q) => q.message)).toEqual(['ittracks 1.0.0-beta.2 is available', 'ittracks 1.0.0-beta.3 is available', 'ittracks 1.0.0-beta.3 is ready to install']);
	});
	it('checks a little after start, then once a day; a failed check is only logged', async () => {
		vi.useFakeTimers();
		try {
			const { autoUpdater, updater } = setup('install', []);
			autoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
			updater.start();
			expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(UPDATE_TIMING.firstMs);
			expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce();
			await vi.advanceTimersByTimeAsync(UPDATE_TIMING.everyMs);
			expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});
	it('switched off in Settings, a check is skipped until it is on again', async () => {
		vi.useFakeTimers();
		try {
			let on = false;
			const { autoUpdater, updater } = setup('notify', [], '1.0.0', () => on);
			updater.start();
			await vi.advanceTimersByTimeAsync(UPDATE_TIMING.firstMs);
			expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
			on = true;
			await vi.advanceTimersByTimeAsync(UPDATE_TIMING.everyMs);
			expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce();
		} finally {
			vi.useRealTimers();
		}
	});
});
