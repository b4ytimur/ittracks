# Desktop shell (spike)

Slice 0 of [Desktop app and sync](../docs/design/desktop-and-sync.md): the unchanged server running in Electron, plus a probe that measures each build. No installers, signing, updates, tray or reminders yet.

```sh
npm run desktop                    # build the server, then open it in a desktop window
node desktop/spike/run.mjs         # the probe, twice, on a fresh temp folder (after npm run build)
npx electron-builder --config desktop/electron-builder.yml --dir   # a packaged build in desktop/dist
node desktop/spike/run.mjs --app <path to the packaged executable>
```

## How it fits together

| File | Runs in | Does |
|---|---|---|
| `main.js` | main process | Reads the config, starts the server, opens the window, quits gracefully |
| `config.js` | anywhere | The settings, from the environment only; builds the server's environment (it never passes the shell's own on) |
| `server-host.js` | main process | Starts `wrapper.js` in a utility process and exposes `ready`, `quit(timeoutMs)` and `exited` |
| `wrapper.js` | utility process | Imports adapter-node's `handler.js`, listens on `127.0.0.1:<port>`, reports `ready` or `fatal` |
| `native-check.js` | utility process | Loads better-sqlite3 and argon2 and reports their versions |
| `window.js` | main process | The window: pages from the server's origin only; other links open in the browser |
| `notify.js`, `probe.js` | main process | The probe's checks, run only when `ITTRACKS_PROBE` is set |
| `spike/run.mjs` | Node | Launches a build twice, stops it gracefully, checks the database and writes `summary.json` |
| `spike/notify-stub.py` | Linux CI | A stand-in notification service, so a headless run can see the notification call |
| `budgets.json` | data | The performance budgets and each target's measured baseline |

Quit: the shell sends `quit`; the wrapper stops accepting requests, checkpoints the WAL (through its own connection, as the server does not take part in the quit yet) and exits with 0. If that takes longer than 3 s the shell kills it and exits with 3. SIGTERM and SIGINT take the same path.

## Settings (environment)

| Variable | Default |
|---|---|
| `ITTRACKS_DATA_DIR` | `ittracks-dev` under the user's app data folder (`%LOCALAPPDATA%` on Windows) |
| `ITTRACKS_PORT` | the first free port from 28760 to 28809 |
| `ITTRACKS_PROBE` | unset; a file path runs the probe and writes its result there (needs `ITTRACKS_DATA_DIR`, since it creates an account and a habit) |
| `ITTRACKS_PROBE_NOTIFY_MS` | 10000; how long the probe waits for the OS to show its notification |

The **Desktop spike** workflow builds and probes six targets (macOS arm64 and x64, ad-hoc signed; Windows x64 and arm64; Linux x64 and arm64) and keeps each build for 7 days. What it found, and the fallback chosen for each check: [Desktop spike results](../docs/design/desktop-spike-results.md).
