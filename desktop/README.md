# Desktop shell

The desktop app of [Desktop app and sync](../docs/design/desktop-and-sync.md): the unchanged server in an Electron utility process, behind one config (`ServerConfig`), with a shell that owns the window, the tray, notifications, dialogs, updates and the server's lifetime. How to install it: [Desktop app](../docs/desktop.md).

```sh
npm run desktop                    # build the server, then open it in a desktop window (the dev build)
node desktop/spike/run.mjs         # the CI probe, twice, on a fresh temp folder (after npm run build)
npx electron-builder --config desktop/electron-builder.yml --dir   # an unpacked dev build in desktop/dist
node desktop/spike/run.mjs --app <path to the packaged executable>
npx electron-builder --config desktop/electron-builder.release.yml --linux deb --publish never   # a release installer
node desktop/ci/smoke.mjs --exe /opt/ittracks/ittracks     # the release smoke test, on the installed app
```

`package.json` overrides two packages under electron-builder 26, which asks for `tar` 7 while the security fixes are only in `tar` 8: `tar` itself, and `node-gyp`, since version 12 can't unpack with `tar` 8. electron-builder 27 asks for `tar` 8 itself, so both overrides go with it.

## Who a build is

Every name, folder, id and port range follows from one channel (`identity.js`), written into the packaged `package.json` as `ittracksChannel`. A build without one is `dev`, so a development build never opens, migrates or hands off to the installed app's data.

| | release | dev, e2e |
|---|---|---|
| Name | ittracks | ittracks dev |
| Folder | `ittracks` | `ittracks-dev` |
| App id | `io.github.ittracks.desktop` | `…desktop.dev` |
| Ports | 28710–28759 | 28760–28809 |
| Discovery file | `~/.ittracks/desktop.json` | `~/.ittracks/desktop-dev.json` |
| Developer tools, `--data-root`, `--probe` | no | yes |

## Where things live

| | macOS | Windows | Linux |
|---|---|---|---|
| Data (`ittracks.db`, its lock, `backups/`) | `~/Library/Application Support/ittracks/data` | `%LOCALAPPDATA%\ittracks\data` | `~/.local/share/ittracks` |
| Window profile and `shell.json` | `~/Library/Application Support/ittracks` | `%LOCALAPPDATA%\ittracks` | `~/.config/ittracks` |
| Logs (`main.log`, `server.log`) | `~/Library/Logs/ittracks` | `%LOCALAPPDATA%\ittracks\logs` | `~/.local/state/ittracks/logs` |

`shell.json` keeps the port, the window's size and place, the page last open, the one-time questions already asked and `lastGood` (see Releases and updates). A data folder inside iCloud Drive, a cloud storage folder, OneDrive, a folder a sync app copies, or a network drive is refused at launch, because SQLite can be damaged there.

## How it fits together

| File | Runs in | Does |
|---|---|---|
| `main.js` | main | The composition root: identity, paths, single instance, server, window, menu, tray, dialogs, quit |
| `identity.js`, `paths.js`, `location-probe.js` | main | Who the build is; where everything lives; whether the data folder is safe |
| `shell-config.js`, `ports.js` | main | `shell.json`; the port, chosen once per install and kept, with a fallback for one launch |
| `server-config.js` | main | The server's whole config and environment (the shell's own environment is never passed on) |
| `server-host.js` | main | Starts `wrapper.js` and turns the protocol into `ready`, `stop`, `exited`, `onMessage`, `onCall` |
| `wrapper.js`, `lock.js`, `native-check.js` | utility process | Takes the data lock, checks the native modules, listens on `127.0.0.1:<port>`, imports `handler.js` |
| `window.js`, `session.js` | main | The window (own origin only, size and place kept); the cookie, permissions and downloads |
| `notify.js`, `tray.js`, `login-item.js` | main | Reminders as OS notifications with Done, Minimum and Snooze; the tray while reminders are on; Start at login (Windows, Linux) |
| `dialogs.js`, `restore.js`, `menu.js` | main | What a stop says and offers; putting a copy back; the menu as data |
| `log.js`, `discovery.js` | main | Log files (home folder written as `~`); the file AI assistants find the app by |
| `updater.js` | main | Updates from GitHub Releases: what each OS does and asks, as data, around each OS's engine |
| `mac-updater.js`, `mac-swap.js` | main, `/bin/sh` | The Mac's engine: electron-updater's check and download, with the install done by swapping the app's own bundle (stage, helper, settle) |
| `probe.js`, `spike/run.mjs`, `spike/notify-stub.py` | main, Node, Linux CI | The CI probe and its driver; a stand-in notification service for headless runs |
| `electron-builder.release.yml`, `ci/smoke.mjs`, `ci/swap-e2e.mjs`, `ci/release-notes.md` | CI | The installers; the smoke test each installed build passes; the Mac update end to end; the draft release's text |

The messages between the shell and the server are defined once, in `src/lib/host/protocol.ts`.

**Sign-in.** Each launch mints a token in memory and sets it as the window's cookie before the first page loads; the server gets only its hash and seeds the session at boot. A request without the cookie gets 401, and `/setup`, `/login` and `/logout` answer 404.

**Reminders.** The server decides what is due and sends `notify`; the shell shows it. A button calls `/api/occurrence/<id>` from the window's session with the app's `Origin`, so it passes the same guard as a page. While reminders are on, the server sends `keepAlive`: on Windows and Linux the app then stays in the tray when its window closes. Switching reminders on the first time offers Start at login (Windows, Linux) or opens System Settings › Notifications (macOS, where Allow starts off).

**Quit.** Windows close, the server stops its jobs, checkpoints and closes the database, and exits 0; the shell kills it only after 10 s and then exits with 3. SIGTERM, SIGINT, a system shutdown and a Windows log-off take the same way.

**When it can't start.** The server reports where it stopped (`fatal` with a stage and a code); `dialogs.js` turns that into words and buttons (Try again, Restore a backup…, Show data folder, Show log files, Report an issue). A server that stops by itself is restarted after 1, 5 and 15 s, then the app says it stopped working.

**Restore.** From Settings › Backups, File › Restore a Backup…, or the damaged-data dialog: the shell asks, stops the server, keeps the current data as `ittracks-before-restore-<UTC>.db` in the backups folder, puts the copy in place and starts again with an integrity check.

## The CI probe

`spike/run.mjs` launches a dev build twice on a fresh folder (`--data-root`, `--probe`) and checks: the server starts in the utility process; the launch's cookie opens Today, no cookie gets 401, `/setup` 404; form posts from another site or port and a foreign `Host` get 403; a habit added and logged is still there after a relaunch, on the same port; the discovery file names the app and the server answers its proof; quitting exits 0 within 3 s, leaves no `-wal` and removes the discovery file. The **Desktop spike** workflow runs it on six targets (macOS arm64 and x64, ad-hoc signed; Windows x64 and arm64; Linux x64 and arm64). What slice 0 found: [Desktop spike results](../docs/design/desktop-spike-results.md).

## Releases and updates

`.github/workflows/release.yml` builds the installers on a `v*` tag that matches `package.json`'s version: macOS dmg and zip for arm64 and x64 (ad-hoc signed, both built on one runner so one `latest-mac.yml` lists them), Windows x64 NSIS (one click, for the user only) and Linux x64 deb. Each is installed on a clean runner and `ci/smoke.mjs` runs on it with a fresh home folder: it starts and writes the discovery file, answers its proof, gives 401 without the cookie and no `/setup`, listens in the release port range, quits with exit code 0 and an empty `-wal`, removes the discovery file, keeps its data in the release folder, connects to nothing but itself and GitHub (Chromium's net log, for what [Privacy](../docs/privacy.md) promises), and stays within the download and install sizes in `budgets.json`. On macOS it also checks that the ad-hoc signature is whole (`codesign --verify`, so macOS offers Open Anyway rather than calling the app damaged) and that Gatekeeper (`spctl`) rejects the build, so the install steps stay true; on Linux it runs with Chromium's sandbox, which the deb's AppArmor profile allows. On Windows and Linux the release before is then installed and run on another clean runner, and this build is installed over it (on Windows with the arguments the updater gives the installer) and has to keep its data; on Windows it also has to leave one entry under Installed apps, and carry the app id over to the shortcut and Start at login. On both Mac architectures `ci/swap-e2e.mjs` tests the Mac update for real: two test builds of the commit (e2e channel, which takes `--update-feed`, `--update-auto` and `--swap-timeout`), a local feed, the swap from the older to the newer one, and the way back from a third version that can't start. Then the files go into a draft release with the text in `ci/release-notes.md`, whose list of what is new is written with each version's number; a person publishes it. A pull request that changes the release files runs the same builds and tests without releasing.

The updater (`updater.js`, only in an installed release build) checks 30 s after start, then daily. Windows asks to download, then to restart now or at quit. A Mac asks the same where the app can replace its own bundle (Squirrel.Mac refuses an ad-hoc signature, so `mac-swap.js` does it): the zip for this Mac is downloaded with its sha512 checked, unzipped into `.<name>.app.update` beside the app and checked (bundle id, version, `codesign --verify`, no quarantine flag); at the quit a `/bin/sh` helper moves the old bundle aside, moves the new one in and opens it; the new version writes `pid` at launch and `started` once its server is ready, and the helper then deletes the old bundle. If the new version quits first, isn't ready within 180 s, or a move fails, the helper stops it, puts the old bundle back and opens it; that version says the update didn't install and keeps it in `shell.json` (`updateFailed`) to offer it only as a download from then on. The helper writes to `main.log`. A translocated app, a read-only disk image or a folder the user can't write gets the notice instead, as does the deb: they say an update exists and open its release page. Nothing downloads, installs or goes back a version by itself, and a prerelease build also sees prereleases. The install runs only after the server stopped cleanly; the new version's server copies the data into `backups/pre-update` before it migrates. `shell.json` keeps `lastGood`, the app and data version of the last start that reached ready: when a version that never started on this data stops, the dialog names the version that worked and offers its release page.
