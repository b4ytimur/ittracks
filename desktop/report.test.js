import { describe, expect, it } from 'vitest';
import { aboutText, closedUnexpectedly, issueUrl, redact, reportAsk, reportFiles, reportName, reportZip, tail } from './report.js';

/** @type {import('./report.js').About} */
const ABOUT = { app: '1.0.0', channel: 'release', versions: { electron: '45.5.0', chrome: '142.0.0.0', node: '22.20.0' }, platform: 'darwin', system: '15.1.0', arch: 'arm64', schema: 24 };

/** The names of the files in a zip, read from its local headers. @param {Uint8Array} bytes */
function zipNames(bytes) {
	const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	/** @type {{ name: string, text: string }[]} */
	const out = [];
	let p = 0;
	while (v.getUint32(p, true) === 0x04034b50) {
		const size = v.getUint32(p + 18, true);
		const nameLen = v.getUint16(p + 26, true);
		const name = new TextDecoder().decode(bytes.subarray(p + 30, p + 30 + nameLen));
		const text = new TextDecoder().decode(bytes.subarray(p + 30 + nameLen, p + 30 + nameLen + size));
		out.push({ name, text });
		p += 30 + nameLen + size;
	}
	return out;
}

describe('problem report', () => {
	it('takes keys, secrets in links, emails and user names out of a log', () => {
		const log = [
			'2026-12-04T10:00:00.000Z [server] GET /q/water?key=itk_AbC123_xyz&value=250',
			'cookie: ittracks_session=s3cr3t; other=1',
			'Authorization: Bearer abc.def-ghi',
			'mail from someone@example.org failed',
			'open C:\\Users\\Sam Smith\\AppData\\Local\\ittracks\\data and C:\\\\Users\\\\sam\\\\x',
			'/home/sam/.config/ittracks and /Users/sam/Library',
			'/Users/sam/ittracks/data/ittracks.db (exit code=1) proof=xyz password=hunter2'
		].join('\n');
		const out = redact(log, '/Users/sam');
		expect(out).not.toMatch(/AbC123|s3cr3t|abc\.def|someone@|Sam Smith|\\sam\\|\/home\/sam|\/Users\/sam|hunter2|proof=xyz/);
		expect(out).toContain('key=…&value=250');
		expect(out).toContain('ittracks_session=…; other=1');
		expect(out).toContain('Bearer …');
		expect(out).toContain('~/ittracks/data/ittracks.db (exit code=1)');
		expect(out).toContain('C:\\Users\\…\\AppData');
		expect(out).toContain('/home/…/.config');
	});

	it('keeps the end of a long log, from the start of a line', () => {
		expect(tail('a\nb\n', 100)).toBe('a\nb\n');
		const long = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n');
		const cut = tail(long, 40);
		expect(cut.split('\n')[0]).toMatch(/^\[the first \d+ bytes are left out\]$/);
		expect(cut.split('\n')[1]).toMatch(/^line \d+$/);
		expect(cut.endsWith('line 99')).toBe(true);
	});

	it('holds about.txt and the newest of each log, redacted', () => {
		/** @type {Record<string, string>} */
		const logs = { 'main.log': 'started in /Users/sam/x with itk_secret\n', 'server.1.log': 'old server line\n', 'main.1.log': 'older\n' };
		const files = reportFiles({ about: ABOUT, readLog: (n) => logs[n] ?? null, home: '/Users/sam' });
		expect(files.map((f) => f.name)).toEqual(['about.txt', 'main.log', 'server.1.log']);
		expect(files[0].text).toBe('ittracks 1.0.0 (release)\nElectron 45.5.0, Chromium 142.0.0.0, Node 22.20.0\nmacOS 15.1.0, arm64\nData version 24\n');
		expect(files[1].text).toBe('started in ~/x with itk_…\n');
		expect(reportFiles({ about: ABOUT, readLog: () => null, home: '' }).map((f) => f.name)).toEqual(['about.txt']);
	});

	it('is a zip of those files, named by the day', () => {
		const bytes = reportZip({ about: ABOUT, readLog: (n) => (n === 'server.log' ? 'ready\n' : null), home: '' }, new Date(2026, 11, 4));
		expect(zipNames(bytes)).toEqual([
			{ name: 'about.txt', text: `${aboutText(ABOUT)}\n` },
			{ name: 'server.log', text: 'ready\n' }
		]);
		expect(reportName(new Date(2026, 0, 5, 23, 59))).toBe('ittracks-report-2026-01-05.zip');
	});

	it('opens a new issue with headings and the version line, and no logs', () => {
		const url = new URL(issueUrl('https://github.com/b4ytimur/ittracks', ABOUT));
		expect(url.pathname).toBe('/b4ytimur/ittracks/issues/new');
		const body = url.searchParams.get('body') ?? '';
		expect(body).toContain('**What happened**');
		expect(body).toContain('ittracks 1.0.0 (release) · Electron 45.5.0, Chromium 142.0.0.0, Node 22.20.0 · macOS 15.1.0, arm64');
		expect(body).not.toContain('Data version');
	});

	it('asks before saving, and the notice after an unexpected close defaults to Not now', () => {
		expect(reportAsk.buttons[reportAsk.cancelId]).toBe('Cancel');
		expect(reportAsk.detail).toMatch(/sends nothing/);
		expect(closedUnexpectedly.buttons[closedUnexpectedly.defaultId]).toBe('Not now');
		expect(closedUnexpectedly.cancelId).toBe(closedUnexpectedly.defaultId);
	});
});
