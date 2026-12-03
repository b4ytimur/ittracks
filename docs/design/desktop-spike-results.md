# Desktop spike results (slice 0)

Slice 0 of [Desktop app and sync](desktop-and-sync.md) asked whether the unchanged server runs in Electron 45 on six targets, and for a measured answer to each unknown. This page records each answer and the fallback chosen. The numbers are in [`desktop/budgets.json`](../../desktop/budgets.json), and the code is in [`desktop/`](../../desktop/README.md).

Measured with Electron 45.5.0 (Chromium 156, Node 24.22.3), electron-builder 26.18.0, better-sqlite3 13.2.0 and @node-rs/argon2 2.2.2. The six builds ran on GitHub runners (the **Desktop spike** workflow), and the macOS arm64 build also ran on a physical Mac with macOS 26.6.2.

## Verdict

The design holds: every required check passes on all six targets, and no stop condition is met on a physical machine. Three things change the plan:

- **Mac reminders work** with the ad-hoc signature once the user turns on Allow notifications, so slice 1 has reminders on macOS too, with a prompt that guides the user to Allow.
- **Ubuntu 24.04 needs an AppArmor profile** for Chromium's sandbox. The deb gets one from electron-builder.
- **Windows is over both size targets**, and pruning the app alone can't bring the unpacked size under 350 MB.

Still open: a person seeing the toast on a physical Windows and Linux machine, the Smart App Control VM, and the keyring prompt on an auto-login Ubuntu VM.

## Acceptance

| # | Check | Result |
|---|---|---|
| 1 | Native modules load in the utility process | Pass on all six. Both modules load from their Node-API prebuilds, with no rebuild (`npmRebuild: false`). |
| 2 | A form saves; the same POST from `http://evil.example` gets 403 | Pass on all six, for `/setup` and `/login`. |
| 3 | A logged habit survives relaunch; a graceful quit leaves `-wal` empty within 3 s | Pass on all six: quit in 59–458 ms with exit code 0, and a 0-byte `-wal`. SIGTERM on macOS and Linux, and `taskkill` without `/F` on Windows, take the graceful path. |
| 4 | Notifications, by script and by a person | Windows: the `show` event fires with the test's Start Menu shortcut. Linux: the stub service gets the `Notify` call. macOS: the banner shows on a physical Mac once Allow is on (below). A person has not yet seen the toast on a physical Windows or Linux machine. |
| 5 | Size, cold start (≤ 1.5 s) and PSS (≤ 400 MB) recorded for each target | Recorded (below). Over target: Windows size, Linux PSS on CI, and the first launch on macOS CI runners. |
| 6 | Smart App Control on a Windows 11 VM | Not done: GitHub runners can't turn it on. Slice 1's rule stays as designed: Windows testers have Smart App Control off or in evaluation mode. |

## Each check and its fallback

| Check | Result | Fallback chosen |
|---|---|---|
| ESM from the asar | The ESM main process and wrapper load from `app.asar` on all six. | None needed. |
| WAL at quit | The utility process exiting does not close the database: 461 KB of `-wal` stayed behind. | The wrapper runs `wal_checkpoint(TRUNCATE)` through its own connection after the server closes, until the server has its own stop functions (slice 1). |
| CSRF | SvelteKit's Origin check works unchanged on `127.0.0.1:<port>`. | None needed. |
| CDP on a production-fused build | `--remote-debugging-port` answers on all six fused builds. | E2E tests drive release-fused builds over CDP; nothing extra to build. |
| Fuse override | `-c.electronFuses.<fuse>=true` on the electron-builder command line flips a single fuse in an e2e build (checked with `@electron/fuses read`). | None needed. |
| AppArmor (Ubuntu 24.04) | Runners have `kernel.apparmor_restrict_unprivileged_userns=1`, and the packaged build does not start with Chromium's sandbox. It runs with `--no-sandbox`. | The deb ships electron-builder 26's AppArmor profile, which its post-install script loads to allow user namespaces for `/opt/<product>/<executable>`. This is read from electron-builder's templates, not yet installed and run; slice 1's deb smoke checks it. `--no-sandbox` is never shipped. AppImage (later) needs its own answer. |
| Web Push in Electron | Subscribing fails on all six: `AbortError: Registration failed - push service not available`. | As designed: the desktop shows its own notifications (the `host` sender), and Web Push only goes from a hub to phones and browsers. |
| Windows notifications | `show` fires once the app's Start Menu shortcut carries the appId as its AppUserModelID. | Slice 1's NSIS installer writes that shortcut. |
| Linux notifications | `Notification.isSupported()` is false without `libnotify4`. | The deb depends on `libnotify4`, which electron-builder's default deb dependencies already list. |
| macOS notifications, ad-hoc signed | On a physical Mac, the first launch registers the app with Allow notifications off and asks for permission, and the first notification gets `show` while macOS presents it as "none". With Allow on, banners show with sound, and the permission survives a rebuild with a new code hash. GitHub macOS runners return `UNErrorDomain error 1`. | Mac reminders ship in slice 1. The app guides the user to turn on Allow the first time a reminder is switched on, and never treats `show` as proof that a banner appeared. A hand check on a physical Mac covers it, since CI runners can't grant permission. |
| Keychain and keyring prompts (cookie encryption fuse off) | No Keychain prompt on the Mac. | The auto-login Ubuntu VM check is still to do. |
| Gatekeeper | The quarantined build is blocked; System Settings › Privacy & Security › Open Anyway lets it run. | The download page gives those steps, as designed. |
| App Translocation | Until Finder moves it, an approved app runs from a random read-only path under `AppTranslocation`. | The download page says to drag the app to Applications before opening it. |
| macOS folder access after a rebuild | A data folder in Documents asks again after every ad-hoc rebuild (the grant is tied to the code hash). iCloud Drive did not ask again. A third-party folder under `~/Library/CloudStorage` could not be tested, because the only one available was read-only. | The data folder stays in Application Support, which never asks. Folder sync (slice 3b) warns that a sync folder in Documents, Desktop or Downloads asks again after each update. |
| An unusable data folder | A read-only folder made the shell show a raw JavaScript error and keep running. | The shell checks the folder before starting and stops with a clear message (exit code 1). |

## Numbers

First launch on a fresh data folder. Cold start runs from process start to the first page loaded. Memory is PSS where the OS reports it (Linux), otherwise the working set, which counts shared pages in each process, so it reads higher and can't be compared with the PSS target.

| Target | Machine | Cold start | Relaunch | Memory | Server | Download | Installed |
|---|---|---|---|---|---|---|---|
| macOS arm64 | physical Mac | 0.94 s | 0.74 s | 728 MB WS | 248 MB WS | 125.5 MB | 302 MB |
| macOS arm64 | runner | 6.71 s | 2.87 s | 739 MB WS | 272 MB WS | 126.6 MB | 303 MB |
| macOS x64 | runner | 3.60 s | 1.68 s | 553 MB WS | 217 MB WS | 130.7 MB | 307 MB |
| Windows x64 | runner | 0.81 s | 0.85 s | 569 MB WS | 201 MB WS | **166.7 MB** | **403 MB** |
| Windows arm64 | runner | 1.19 s | 1.24 s | 604 MB WS | 220 MB WS | **164.5 MB** | **402 MB** |
| Linux x64 | runner, Xvfb | 2.68 s | 0.89 s | **484 MB PSS** | 178 MB PSS | 133.9 MB | 320 MB |
| Linux arm64 | runner, Xvfb | 1.21 s | 0.93 s | **494 MB PSS** | 181 MB PSS | 135.0 MB | 325 MB |

Targets: cold start 1.5 s (stop at 3 s), PSS 400 MB (stop at 500 MB), download 150 MB, installed 350 MB, quit 3 s. Until installers exist, the download is the macOS zip and a tar.gz of the unpacked app elsewhere.

- **Cold start.** The same macOS arm64 build starts in 0.94 s on a physical Mac and in 6.7 s on a runner, and every relaunch on a runner is faster than its first launch. The first launch on a fresh VM is slow, so the 1.5 s target and the 3 s stop are judged on physical machines, and runner numbers are kept as a trend. Why the macOS runners are this slow is not verified.
- **PSS on Linux.** It is over the target and under the stop. The GPU process takes 97–101 MB of it under Xvfb's software rendering, where an earlier measurement saw 20 MB, and the server takes 178–181 MB in the utility process. Slice 1 measures PSS on a physical Linux desktop before acting on it.
- **Size on Windows.** The app's own files are about 48 MB (on Linux: `app.asar` 18 MB, the unpacked native modules 29 MB, the migrations 1.5 MB). Most of the native modules' size is better-sqlite3's prebuilds for all eight platforms. The rest of each build is Electron itself: about 270 MB on Linux and, by subtraction, about 355 MB on Windows. Pruning the app to 25 MB saves about 23 MB, which leaves Windows at about 380 MB unpacked. Fallback: slice 1 prunes the app first, measures the NSIS download (LZMA compresses better than the tar.gz here), and then sets a Windows-only installed-size target from the measured install.

## Not done

- A person sees the toast on a physical Windows machine and a physical Linux machine.
- Smart App Control's verdict on the unsigned build, on a Windows 11 VM.
- No keyring prompt on an auto-login Ubuntu VM.
- Folder access after a rebuild for a third-party cloud-storage folder on macOS.
