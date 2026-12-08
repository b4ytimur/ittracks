// The Mac update as a bundle swap. Squirrel.Mac only installs into an app with a stable code
// signature, and an ad-hoc signed build has none, so the Mac app replaces its own bundle instead:
//
//   stage   after the download (sha512 checked by electron-updater): unzip next to the app, check
//           the bundle id, version and ad-hoc signature, and clear the quarantine flag
//   swap    after the app quits: a /bin/sh helper moves the old bundle aside, moves the new one in
//           and opens it
//   settle  the new version writes `pid` at launch and `started` once its server is ready; the
//           helper then deletes the old bundle. If the new version quits first or isn't ready in
//           time, or a move fails, the helper puts the old bundle back, opens it, and leaves
//           `rolled-back` naming the version that didn't work
//
// The stage folder sits beside the bundle (`.<name>.app.update`), so every move is a rename on one
// volume. Its path and the `plan.json`, `pid` and `started` files are the contract between one
// version's helper and the next version's app: change them only with a fallback for both sides.
// Each part takes what it touches as inputs (file system, commands, spawn), so all of it runs in
// tests on any OS.
import { spawn as nodeSpawn } from 'node:child_process';
import { constants, accessSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const SWAP = Object.freeze({
	/** How long the helper waits for the new version's server to be ready: the server's own limit (120 s) plus the shell's start. */
	timeoutS: 180,
	/** Opens a bundle as a new instance, through Launch Services, as a double-click does. */
	opener: Object.freeze(['/usr/bin/open', '-n']),
	files: Object.freeze({ plan: 'plan.json', pid: 'pid', started: 'started', helper: 'helper.pid', rolledBack: 'rolled-back', staged: 'new', previous: 'previous.app', failed: 'failed.app' })
});

/** An error the swap gives up with; `code` names the step. */
export class SwapError extends Error {
	/** @param {string} code @param {string} message */
	constructor(code, message) {
		super(message);
		this.code = code;
	}
}

/** The .app bundle an executable runs from (…/X.app/Contents/MacOS/x), or null. @param {string} execPath */
export function bundleOf(execPath) {
	const macos = dirname(execPath);
	const contents = dirname(macos);
	const app = dirname(contents);
	return basename(macos) === 'MacOS' && basename(contents) === 'Contents' && app.endsWith('.app') ? app : null;
}

/** The folder beside the bundle that holds the staged update and the swap's files. @param {string} bundle */
export const stageDirOf = (bundle) => join(dirname(bundle), `.${basename(bundle)}.update`);

/**
 * @typedef {{ ok: true } | { ok: false, why: 'translocated' | 'read-only' | 'not-writable' }} SwapPlace
 */

/**
 * Whether the app can replace its own bundle where it is. It can't when macOS runs it from a random
 * read-only copy (App Translocation: opened from Downloads or a disk image, never moved), from a
 * read-only disk image, or from a folder this user can't write (Applications on an account
 * without admin rights). Moving the bundle needs write access to its folder and to the bundle.
 * @param {string} bundle
 * @param {(p: string) => void} [access]  throws when `p` isn't writable (fs.accessSync with W_OK)
 * @returns {SwapPlace}
 */
export function swapPlace(bundle, access = (p) => accessSync(p, constants.W_OK)) {
	if (bundle.includes('/AppTranslocation/')) return { ok: false, why: 'translocated' };
	for (const p of [dirname(bundle), bundle]) {
		try {
			access(p);
		} catch (e) {
			return { ok: false, why: /** @type {NodeJS.ErrnoException} */ (e).code === 'EROFS' ? 'read-only' : 'not-writable' };
		}
	}
	return { ok: true };
}

/**
 * The release's zip for this Mac: arm64 on Apple silicon (an x64 install there moves to arm64, as
 * electron-updater does), x64 on Intel. Apple silicon takes the x64 zip when no arm64 one is
 * published; Intel never takes arm64.
 * @template {{ url: URL }} F
 * @param {F[]} files
 * @param {boolean} arm64Mac
 * @returns {F | null}
 */
export function pickMacZip(files, arm64Mac) {
	const zips = files.filter((f) => f.url.pathname.toLowerCase().endsWith('.zip'));
	const isArm = (/** @type {F} */ f) => /arm64/i.test(decodeURIComponent(f.url.pathname));
	return zips.find((f) => isArm(f) === arm64Mac) ?? (arm64Mac ? zips.find((f) => !isArm(f)) : undefined) ?? null;
}

/** A string value from an XML property list. @param {string} xml @param {string} key */
export function plistValue(xml, key) {
	const m = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(xml);
	return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : null;
}

/**
 * The commands the swap runs. macTools gives the real ones; tests pass their own.
 * @typedef {object} SwapTools
 * @property {(zip: string, into: string) => Promise<void>} unzip  symlinks and the signature intact
 * @property {(app: string) => Promise<string>} infoXml  Contents/Info.plist as XML
 * @property {(app: string) => Promise<void>} verify  throws unless the signature is whole
 * @property {(app: string) => Promise<void>} clearQuarantine
 * @property {(app: string) => Promise<boolean>} quarantined  whether any file still has the flag
 * @property {() => Promise<boolean>} arm64Mac  Apple silicon, also when this build runs under Rosetta
 */

/**
 * macOS's own tools, through a command runner that resolves stdout and rejects on a non-zero exit.
 * @param {(cmd: string, args: string[]) => Promise<string>} run
 * @returns {SwapTools}
 */
export function macTools(run) {
	return {
		// ditto keeps symlinks and file modes, which Electron's frameworks and the signature need;
		// --noqtn doesn't carry a quarantine flag from the zip onto the files.
		unzip: async (zip, into) => void (await run('/usr/bin/ditto', ['-x', '-k', '--noqtn', zip, into])),
		infoXml: async (app) => {
			const file = join(app, 'Contents', 'Info.plist');
			const text = readFileSync(file, 'latin1');
			return text.startsWith('bplist') ? run('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', file]) : readFileSync(file, 'utf8');
		},
		verify: async (app) => void (await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])),
		// xattr exits 1 for every file without the flag, which is most of them.
		clearQuarantine: async (app) => void (await run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', app]).catch(() => {})),
		quarantined: async (app) => (await run('/usr/bin/find', [app, '-xattrname', 'com.apple.quarantine', '-print'])).trim() !== '',
		arm64Mac: async () => process.arch === 'arm64' || (await run('/usr/sbin/sysctl', ['-n', 'hw.optional.arm64']).then((s) => s.trim() === '1', () => false))
	};
}

/**
 * Unzips a downloaded update beside the bundle and checks it before anything is replaced: one app
 * in the zip, the same bundle id as this app, the version the feed named, no quarantine flag left
 * and a whole ad-hoc signature. Resolves the staged bundle's path.
 * @param {object} o
 * @param {string} o.zip      the download, its sha512 already checked
 * @param {string} o.bundle   this app's bundle
 * @param {string} o.version  the version the feed named
 * @param {SwapTools} o.tools
 * @returns {Promise<string>}
 */
export async function stageUpdate({ zip, bundle, version, tools }) {
	const dir = stageDirOf(bundle);
	const into = join(dir, SWAP.files.staged);
	rmSync(into, { recursive: true, force: true });
	mkdirSync(into, { recursive: true });
	await tools.unzip(zip, into);
	const apps = readdirSync(into).filter((n) => n.endsWith('.app'));
	if (apps.length !== 1) throw new SwapError('ERR_SWAP_BUNDLE', `The download holds ${apps.length} apps, not one.`);
	const app = join(into, apps[0]);
	const [mine, theirs] = await Promise.all([tools.infoXml(bundle), tools.infoXml(app)]);
	const id = plistValue(mine, 'CFBundleIdentifier');
	if (!id || plistValue(theirs, 'CFBundleIdentifier') !== id) throw new SwapError('ERR_SWAP_BUNDLE', `The download is another app (${plistValue(theirs, 'CFBundleIdentifier')}, not ${id}).`);
	const got = plistValue(theirs, 'CFBundleShortVersionString');
	if (got !== version) throw new SwapError('ERR_SWAP_BUNDLE', `The download is version ${got}, not ${version}.`);
	await tools.clearQuarantine(app);
	if (await tools.quarantined(app)) throw new SwapError('ERR_SWAP_QUARANTINE', 'The quarantine flag could not be cleared, so macOS would block the new version.');
	try {
		await tools.verify(app);
	} catch (e) {
		throw new SwapError('ERR_SWAP_SIGNATURE', `The new version's signature is not whole: ${String(/** @type {Error} */ (e)?.message ?? e)}`);
	}
	return app;
}

/**
 * The helper, run by /bin/sh -c after the app quits, with its inputs in the environment (startSwap)
 * and the new app's launch arguments as its own. POSIX sh, so the tests run it on Linux too.
 */
export const SWAP_SCRIPT = String.raw`
log() { printf '%s [swap] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$SWAP_LOG"; }
app=$SWAP_APP
new=$SWAP_NEW
dir=$SWAP_DIR
old="$dir/previous.app"
failed="$dir/failed.app"
echo $$ > "$dir/helper.pid"

# Opens the version at $app again and leaves a note for it naming the version that didn't work.
give_up() {
  printf '%s\n' "$SWAP_VERSION" > "$dir/rolled-back"
  $SWAP_OPEN "$app" --args "$@"
  exit 1
}

# The app quits first: nothing may run from the bundle while it moves.
i=0
while kill -0 "$SWAP_PID" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -gt 600 ]; then log "the app did not quit within 60 s; nothing changed"; exit 1; fi
  sleep 0.1
done

if [ ! -d "$new" ] || [ ! -d "$app" ]; then log "a bundle is missing ($new, $app); nothing changed"; exit 1; fi
rm -rf "$old" "$failed" "$dir/pid" "$dir/started" "$dir/rolled-back"
if ! mv "$app" "$old"; then
  log "could not move $app aside; nothing changed"
  give_up "$@"
fi
if ! mv "$new" "$app"; then
  log "could not move the new version in; putting the old one back"
  mv "$old" "$app"
  give_up "$@"
fi
log "replaced $app with $SWAP_VERSION; opening it"

# Stops whatever runs from the new bundle, puts the old one back and opens it.
rollback() {
  why=$1
  shift
  log "going back: $why"
  pids="$(cat "$dir/pid" 2>/dev/null) $(ps ax -o pid= -o command= | awk -v p="$app/Contents/MacOS/" 'index($0, p) { print $1 }')"
  for p in $pids; do [ "$p" != "$$" ] && kill -TERM "$p" 2>/dev/null; done
  i=0
  while [ "$i" -lt 150 ]; do
    alive=
    for p in $pids; do [ "$p" != "$$" ] && kill -0 "$p" 2>/dev/null && alive=1; done
    [ -z "$alive" ] && break
    i=$((i + 1))
    sleep 0.2
  done
  for p in $pids; do [ "$p" != "$$" ] && kill -KILL "$p" 2>/dev/null; done
  if ! mv "$app" "$failed"; then
    log "could not move $SWAP_VERSION aside; the old version is at $old"
    $SWAP_OPEN "$app" --args "$@"
    exit 1
  fi
  if ! mv "$old" "$app"; then
    log "could not put the old version back (it is at $old); keeping $SWAP_VERSION"
    mv "$failed" "$app"
    $SWAP_OPEN "$app" --args "$@"
    exit 1
  fi
  log "put the version that ran before back; opening it"
  give_up "$@"
}

if ! $SWAP_OPEN "$app" --args "$@"; then rollback "macOS could not open $SWAP_VERSION" "$@"; fi
waited=0
while [ ! -f "$dir/started" ]; do
  p=$(cat "$dir/pid" 2>/dev/null)
  if [ -n "$p" ] && ! kill -0 "$p" 2>/dev/null; then
    sleep 1
    [ -f "$dir/started" ] && break
    rollback "$SWAP_VERSION quit before it was ready" "$@"
  fi
  if [ "$waited" -ge "$SWAP_TIMEOUT" ]; then rollback "$SWAP_VERSION was not ready within $SWAP_TIMEOUT s" "$@"; fi
  sleep 1
  waited=$((waited + 1))
done
log "$SWAP_VERSION is running; removing the old version"
rm -rf "$old"
rm -rf "$dir"
exit 0
`;

/** Writes a small file whole: a reader never sees half of it. @param {string} file @param {string} text */
function writeWhole(file, text) {
	writeFileSync(`${file}.partial`, text);
	renameSync(`${file}.partial`, file);
}

/**
 * Starts the helper, detached so it outlives the app, with a clean environment. Call last, as the
 * app quits: the helper waits for this process to exit before it moves anything.
 * @param {object} o
 * @param {string} o.bundle
 * @param {string} o.staged   stageUpdate's result
 * @param {string} o.version  the staged version
 * @param {string} o.from     this version
 * @param {string} o.logFile  the helper appends its lines here (the shell's main.log)
 * @param {string[]} [o.args]  the new app's launch arguments (test builds only)
 * @param {number} [o.timeoutS]
 * @param {readonly string[]} [o.opener]
 * @param {number} [o.pid]
 * @param {typeof nodeSpawn} [o.spawn]
 */
export function startSwap({ bundle, staged, version, from, logFile, args = [], timeoutS = SWAP.timeoutS, opener = SWAP.opener, pid = process.pid, spawn = nodeSpawn }) {
	const dir = stageDirOf(bundle);
	writeWhole(join(dir, SWAP.files.plan), JSON.stringify({ fmt: 1, version, from }));
	const child = spawn('/bin/sh', ['-c', SWAP_SCRIPT, 'ittracks-swap', ...args], {
		detached: true,
		stdio: 'ignore',
		env: {
			PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
			SWAP_PID: String(pid),
			SWAP_APP: bundle,
			SWAP_NEW: staged,
			SWAP_DIR: dir,
			SWAP_LOG: logFile,
			SWAP_TIMEOUT: String(Math.max(1, Math.round(timeoutS))),
			SWAP_VERSION: version,
			SWAP_OPEN: opener.join(' ')
		}
	});
	child.unref();
	return child;
}

/** Whether a process runs. @param {number} pid */
function alive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return /** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM';
	}
}

/**
 * What a launch finds of a swap, read before the server starts.
 * - The helper put this version back after `version` failed: `rolledBack` names it, the files go.
 * - This is the version a swap just opened: `pid` is written now, and `ready()` writes `started`,
 *   which tells the helper to delete the old bundle (or deletes it here when the helper is gone).
 * - Anything else (a staged update the app quit without installing) is removed, unless a helper
 *   still runs.
 * @param {object} o
 * @param {string} o.bundle
 * @param {string} o.version  this app's
 * @param {(line: string) => void} o.log
 * @param {number} [o.pid]
 * @param {(pid: number) => boolean} [o.isAlive]
 * @returns {{ rolledBack: string | null, ready: () => void }}
 */
export function settleSwap({ bundle, version, log, pid = process.pid, isAlive = alive }) {
	const dir = stageDirOf(bundle);
	const f = (/** @type {keyof typeof SWAP.files} */ k) => join(dir, SWAP.files[k]);
	const none = { rolledBack: null, ready: () => {} };
	if (!existsSync(dir)) return none;
	const read = (/** @type {string} */ file) => {
		try {
			return readFileSync(file, 'utf8').trim();
		} catch {
			return null;
		}
	};
	const remove = () => {
		try {
			rmSync(dir, { recursive: true, force: true });
		} catch (e) {
			log(`[update] could not remove ${dir}: ${String(e)}`);
		}
	};
	const helper = Number(read(f('helper')));
	const helperRuns = Number.isInteger(helper) && helper > 0 && helper !== pid && isAlive(helper);
	const failed = read(f('rolledBack'));
	if (failed) {
		log(`[update] ${failed} did not start, so the helper put ${version} back`);
		remove();
		return { rolledBack: failed, ready: () => {} };
	}
	let plan = null;
	try {
		plan = JSON.parse(read(f('plan')) ?? 'null');
	} catch {
		// A damaged plan is no plan.
	}
	if (plan?.version === version) {
		try {
			writeWhole(f('pid'), String(pid));
		} catch (e) {
			log(`[update] could not write the launch's pid: ${String(e)}`);
		}
		log(`[update] opened by the update from ${plan.from ?? 'an older version'}`);
		let told = false;
		return {
			rolledBack: null,
			ready: () => {
				if (told) return;
				told = true;
				try {
					writeWhole(f('started'), version);
				} catch (e) {
					log(`[update] could not tell the helper this version is ready: ${String(e)}`);
				}
				if (!helperRuns || !isAlive(helper)) {
					log('[update] the helper is gone; removing the old version here');
					remove();
				}
			}
		};
	}
	if (!helperRuns) remove();
	return none;
}
