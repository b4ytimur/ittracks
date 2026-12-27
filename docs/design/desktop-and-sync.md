# Desktop app and sync: design

**Status:** slices 0 and 1 are built (the spike, and the desktop app's technical preview: [desktop/](../../desktop/README.md), install steps in [Desktop app](../desktop.md)); each release build is installed over the release before on Windows and Linux, while the NSIS update from a local feed of slice 1's acceptance 2 is still open. Slice 2a is built, and of slice 2b the engine's core for every table is, switched off and used by nothing yet (what it has and lacks: Slice 2b in the Roadmap). The rest is a design plan. Code facts (file paths, line numbers, counts) refer to commit cb3b309 of this repository. External facts (versions, vendor terms, platform behaviour) were checked in November and December 2026.

ittracks today is a SvelteKit server with SQLite in one Docker container, used through the browser. This design adds two things:

- **A desktop app.** A one-click Electron app for macOS, Windows and Linux that runs the unchanged server locally. It works with no account and asks no question at first run.
- **Optional sync.** Computers sync through a folder the user already syncs with a file-sync service, or through the user's own ittracks server (a hub), which also serves phones through the web app. A hosted hub, called Cloud in this document, comes later.

Four commitments shape the design:

1. Each device writes its own change log plus snapshots. A live database is never put in a synced folder.
2. The hub is a full peer: it runs the same sync engine on its own replica, so the web app, phones, MCP, statistics, reminders and backups work from it.
3. Folder sync is end-to-end encrypted from the start.
4. A proof harness gates sync: no one can switch sync on before the harness passes.

"Key choices at a glance" summarises the main choices. "Decisions" gives D1 to D10, each with the decision and why; D1 to D9 also list the rejected alternatives. "Names" lists the names the decisions use. "Roadmap" orders the work into slices, "Risks" ranks what could go wrong, and "Terms" explains terms and code names. Detailed specifications for each part are written when its slice starts.

**Facts this design relies on:**
- **SQLite 3.53.1** (better-sqlite3 13.2 inside Electron 45 reports 3.54.1; slice 2b reruns these tests): column diffs and cascade triggers work; TEMP triggers fire only on their own connection; a persistent trigger calling a UDF breaks other connections' writes.
- **Code at cb3b309:** sets share one `path` (`src/lib/server/core/log.ts:594-601`); `_summary` holds single values, not only totals (`src/lib/server/core/log.ts:487-498`); `pickTask` in `src/lib/engine/fill.ts:44` takes `random` as a parameter.
- **External:** Electron 45 is current; Drizzle's node:sqlite driver is beta-only.

## Key choices at a glance

| Choice | What it means | Slice |
|---|---|---|
| No domain for the desktop app | The appId is `io.github.ittracks.desktop` (dev and e2e builds add `.dev`), frozen at 1.0.0; 1.0.0-beta.1 had `io.github.b4ytimur.ittracks`, from before the project moved to the `ittracks` GitHub organisation. A domain is needed later only for a public server and the hosted hub. | 1, 1c; domain in 4, 5a |
| macOS: ad-hoc signed, never notarized | Builds are ad-hoc signed (`identity: "-"`). The user clicks Open Anyway at the first launch and after each manual update (no Control-click override since macOS Sequoia). The updater replaces the app's own bundle where it can (the bundle swap, in Signing below) and is `notify` elsewhere, and there is no Start at login on macOS. Reminders work with the ad-hoc signature once the user turns on Allow notifications (slice 0, on a physical Mac), so the Mac app has reminders, and switching them on sends a first notification so that macOS asks for Allow then. No Mac App Store. Apple signing is revisited if Mac users ask for auto-update. | 0, 1 |
| Windows: NSIS installer only | No Microsoft Store. Data lives in `%LOCALAPPDATA%\ittracks` (non-roaming, so a roaming profile never copies the database, its device id or `secrets.json` to another PC), and the uninstaller keeps it (`deleteAppDataOnUninstall: false`). | 1 |
| Windows signing through SignPath Foundation | SignPath Foundation's free signing for open-source projects, applied for once an unsigned NSIS release has shipped. Each release is approved in SignPath's portal, and `NsisUpdater` pins the publisher "SignPath Foundation". SignPath's terms forbid signing upstream binaries with the project's subscription, so Electron's DLLs and the prebuilt `.node` modules ship unsigned (`check-package.mjs` lists them as allowed unsigned). Whether the renamed main executable counts as the project's own, and whether Smart App Control runs the app, are UNVERIFIED (a VM check in 1c). There is no paid fallback: if SignPath declines or approval lags, the installer stays unsigned (SmartScreen "Run anyway"; Smart App Control blocks it, with no per-app override), and 1.0 may ship unsigned on Windows. SignPath's terms also need an OSI licence without commercial dual-licensing, no proprietary components, and a code signing policy and privacy statement on the project's website (repository docs or GitHub Pages). | 1c |
| First run asks nothing | `zeroQuestion`: the app opens in Local mode with the "Your habits stay on this computer. … Connect it" banner. `askDevices` stays available as onboarding data. | 1, 3a |
| Sync secrets in a file | A 0600 `secrets.json` beside the database, read through `SecretReader`. Async safeStorage is a later swap-in behind the same interface. | 3a |
| Two separate sets of habits are not merged | No merge in v1. Join asks which set to keep; the other stays in its pre-Join backup. | 3b |
| Computers first | After 3a comes 3b (folder), then 4 (own server and phones); H runs in parallel, before 4. The order can be revisited. | 3b, H, 4 |
| Own server private until slice 4 | The own server is reachable only through Tailscale (phones need the Tailscale app then) until slice 4, where the public-server hardening ships. Going public is an additive step that needs a domain then. | H, 4 |
| Hosted hub (Cloud) | Later; its product, legal and pricing choices are open and not covered here. | 5a, 5b |

## Decisions

### D1 Shell and process model

**Decision.** Electron 45 (45.5.0, Node 24.22), with electron-builder 26 and electron-updater 6.8 on GitHub Releases (draft first, then publish).
- **Main process:** the shell only (windows, tray, notifications, updater, single-instance lock, Start at login on Windows and Linux). Sync secrets live in a 0600 `secrets.json` beside the DB, which the shell writes inside a confirmed `applySync` and the server reads through `SecretReader` (slice 3a; D9). `ittracks://` deep links are not in v1 (Possible later, in the Roadmap).
- **Signing, as the shell sees it (Signing, in D10):** macOS builds are ad-hoc signed and never notarized. Squirrel.Mac updates only signed apps ([Electron](https://electronjs.org/docs/latest/tutorial/code-signing)), so the Mac app installs an update by swapping its own bundle (`desktop/mac-swap.js`): electron-updater checks the feed and downloads the zip with its sha512 checked; the app unzips it beside itself and checks the bundle id, the version, the ad-hoc signature and that no quarantine flag is left; after the quit a `/bin/sh` helper moves the old bundle aside, moves the new one in and opens it, and deletes the old one once the new version says its server is ready, or puts it back if the new version quits first or isn't ready in time. The sha512 comes from the same release as the zip, so it proves the download is whole, not who made it; TLS to GitHub is the trust root, as for the unsigned Windows installer. Where the app can't replace itself (App Translocation, a read-only disk image, a folder the user can't write), the updater is `notify`: it says an update exists and links the download. Electron documents notifications as requiring a code-signed app (unsigned binaries get `failed`, [Electron](https://www.electronjs.org/docs/latest/tutorial/notifications)), but slice 0 showed that the ad-hoc signature counts: macOS registers the app with Allow notifications off, and once the user turns it on, banners show and the permission survives updates ([results](desktop-spike-results.md)). The `show` event fires either way, so it is no proof that a banner appeared. Start at login is not offered on a Mac, because login items can silently fail to register unless the app is signed and notarized (the same code-signing page). Windows ships the NSIS installer only.
- **Server:** runs in a `utilityProcess` through a wrapper that:
  1. builds the env from `ServerConfig`, never spreading `process.env`;
  2. listens on `127.0.0.1:<port>`;
  3. imports `handler.js` from `server-build/`;
  4. reports boot errors over a MessagePort;
  5. on `quit`, emits `sveltekit:shutdown`: stop the timers, `wal_checkpoint(TRUNCATE)`, close.
- **Port:** chosen once per install from 28710–28759 (dev and e2e builds: 28760–28809) and saved; a visible fallback if it is taken. `ORIGIN` equals the window URL exactly.
- **DB location:** local, non-roaming per-user storage; on Windows `%LOCALAPPDATA%\ittracks` (Windows ships only the NSIS installer; the local folder rather than Electron's default Roaming `%APPDATA%`, because a roaming profile would copy the database, its device id and `secrets.json` to other PCs), which the NSIS uninstaller keeps (`deleteAppDataOnUninstall: false`). One process per DB file is a precondition the shell guarantees with the lock beside the DB. Paths inside sync roots are refused.

**Why.** The server runs unchanged on one runtime, with one pinned Chromium (on Cloud, only with the `db` seam's `context()` per request and per job). SvelteKit stays on Kit 2.70.x for slice 1 and moves to Kit 3 in slice 1b. Loopback keeps cookies, the service worker, CSRF and MCP working. Cost: 120–160 MB downloads.

**Rejected alternatives.**
- *Tauri + Node sidecar:* three webviews, Rust, sidecar lifecycle code.
- *Main process:* synchronous SQLite freezes the UI, and adapter-node takes over the signals.
- *child_process:* needs the RunAsNode fuse.
- *Custom protocol or socket hybrid:* the `"null"` origin breaks CSRF, the Cache API refuses the scheme, and MCP needs HTTP.
- *Random port:* orphans the outbox and the MCP config.
- *No shell:* not one-click.

```ts
interface ServerConfig {                      // the server reads nothing else
  dbPath: string; migrationsDir: string; backupsDir: string;
  port: number; origin: string; allowedHosts: string[] | 'any'; bodySizeLimit: string;
  auth: { mode: 'password' } | { mode: 'local'; sessionHash: string };   // passkey later (hosted hub)
  notify: 'host' | 'webpush'; offlineCache: boolean; sync: SyncConfig;
  // …and later keys (reachability, onboarding, secrets, tuning, hub, …)
}   // messages: server→shell ready | fatal{stage, code} | notify | keepAlive | call (+ progress 2a);
    //           shell→server quit{timeoutMs} | reply (+ credential{ref, secret} only with the later safeStorage swap-in, D9)
```

### D2 SQLite driver

**Decision.** better-sqlite3 13.2 and Drizzle 0.45.4, unchanged.
- Version 13 is Node-API 10 with prebuilds for 8 targets: no electron-rebuild. `.node` files are unpacked from the asar.
- argon2 stays. Packaging runs once per OS, cross-building both arches (per-arch jobs overwrite each other's `latest*.yml`), and a native runner per OS/arch smoke-tests each artifact.
- One SQLite build everywhere keeps triggers identical on every replica (if a phone ever runs sqlite-wasm, this becomes a minimum SQLite version checked at boot).
- The engine uses a narrow `SyncDb` (`run`/`all`/`transaction`), leaving room for a phone adapter. The runtime-neutral sync core lives in `src/lib/sync/` (no `node:*`, Drizzle or app imports; WebCrypto and `@noble/hashes`; a browser-bundle check in CI); Node stores and the harness live under `src/lib/server/sync/`.
- Slice 0 confirms loading in Electron 45 (third-party proof exists only for 44).

**Why.** The least change; the driver is already confined to `src/lib/server/db/index.ts`, apart from Drizzle's better-sqlite3 migrator in `src/hooks.server.ts` and `scripts/seed-demo.mjs`, which opens the database with better-sqlite3 directly.

**Rejected alternatives.**
- *node:sqlite:* experimental on Node 24, Drizzle supports it only in betas, its sessions inside Electron are unverified, and changesets are unused (D4).
- *better-sqlite3 12:* per-ABI rebuilds.
- *SQLCipher:* another native build (D9).

### D3 Mode model

**Decision.** Two axes, both data:
- **Preset** (per launch): `desktop` or `server`, a named bundle of `ServerConfig` values.
- **Sync mode** (the user's choice, device-local): `local`, `folder` or `hub`. Cloud is `hub` at the Cloud URL; self-hosted is `hub` at the URL of the user's own server. No code branches on "cloud".

**The only component that varies per mode is the `BlobStore` adapter**, with its `codec` parameter. Capture, stamper, kernel, deriver and `SyncLog` are identical everywhere. Local is `sync: null`: the engine is idle and capture is 0.

**Mode switches are data operations:** *Create group* publishes a baseline snapshot; *Join group* takes a kept copy of the local DB, then adopts the group's snapshot; `account.id` never changes, because natural keys use one constant namespace. *Leave* keeps the copy and keeps capture on (`sync_meta.left`), recording changes made while away so they are not lost, until *Connect again* re-homes them into the group or *Forget them* returns to plain local mode. A restore while synced is one replace batch in the same group. Merging two independent histories is out of scope for v1: Join asks which set of habits to keep, the replaced side stays in its pre-Join backup, and *Combine into the older group* is built later only if testers hit the limit.

**Phones** sync through `hub`, because folders on phones work only via iCloud Drive or a locally synced Android folder.

**Onboarding is data.** One step renderer (slice 3a) serves first run and Settings › Add a device, and it offers only adapters that exist. The `desktop` preset's `onboarding` key picks the flow; the choices are `folder`, `cloud` and `self-hosted`, because "server" names a preset.

**Why.** Parameterized and scale-invariant: one engine, alone or behind any store.

**Rejected alternatives.**
- *Per-mode code paths, or separate hosted and self-hosted modes:* both break scale-invariance.
- *A "Remote" thin-client desktop mode:* the PWA already is one.
- *Local with capture on:* the log grows unread. (A device that chose Leave keeps recording until Connect again or *Forget them*; that is not plain local mode.)

```ts
type SyncConfig = null                         // read from sync_meta.config; the shell keeps only the secret ref
  | { transport: 'folder'; path: string; realPath: string; codec: 'aead'; keyRef: string | null }  // null = ask at each start
  | { transport: 'folder'; path: string; realPath: string; codec: 'none' }   // server preset only: the hub's replica
  | { transport: 'hub'; url: string; tokenRef: string };                     // groupId lives only in sync_meta
type Step = { kind: 'ask'; id: string; options: { label: string; then: Step[] }[] }
  | { kind: 'pick-sync'; offer: ('folder' | 'cloud' | 'self-hosted')[]; intent: 'create-or-join' | 'join' } | { kind: 'join-link' };
const FLOWS: Record<string, Step[]> = {
  zeroQuestion: [{ kind: 'join-link' }],      // "Already use ittracks? Connect." Asks nothing.
  askDevices: [{ kind: 'ask', id: 'several-devices', options: [
    { label: 'Just this device', then: [] },
    { label: 'Several devices', then: [{ kind: 'pick-sync', offer: ['folder', 'cloud', 'self-hosted'], intent: 'create-or-join' }] }] }],
};
```

**First run.** `zeroQuestion`: the app opens in Local mode with the "Your habits stay on this computer. … Connect it" banner. `askDevices` stays available as onboarding data but is not the default; the `onboarding` key can select it once a second mode exists.

### D4 Sync unit and capture

**Decision.** The unit is a **cell change**: a register (value, HLC, device) keyed by (table, rowKey, column).
- Row existence is up to four registers: when the row was last put in (`_ins`), deleted (`_del`), put back by Undo (`_back`) and let go because its time in the trash was up (`_final`). Each keeps the latest it has seen, so the order changes arrive in never matters. Which one counts is per table (`existence`): on a delete-wins table only a later `_ins` or `_back` beats `_del`; on a last-wins table a later edit does too.
- An Undo that inserts the row again sends `_back` and only the cells that differ from what the row held when it left here, so it doesn't undo what other devices changed on it meanwhile.
- `settings.data` has one register per key path, cut by the manifest's rules (`doc.ts`): a setting whole, one per key, or one per thing in a list plus one for their order. The device's own `timeZone` and the Stats board it was on stay local. Days need no shared time zone: each device takes the one its browser is in, and what a day became by itself (missed, paused) is worked out on every device from data that is the same.
- A settings save writes out everything, also what the app only assumed. So a register holds what differs from what the app starts with, as the app itself reads it: a default written out is no change, and can't undo a setting made elsewhere.
- A setting only a newer version knows is kept in `sync_shadow`, out of the way of this one.
- An occurrence's entries are **one register, `$entries`**: canonical JSON without ids. Sets have no natural key, and saves replace the whole day.
- Add-up counters stay ordinary registers in v1; a grow-only `tally` table is deferred until users report lost counts. Tap-time op ids (slice 2a) stop doubled offline +1s.
- Slips and cravings are delete-wins rows with `_del`; only events are grow-only (synced, so AI history spans devices), and they carry no note text. Events get a `uid` and an HLC; `seq` stays local, and `markedVia` orders by HLC.

**Capture: persistent AFTER INSERT/UPDATE/DELETE triggers.**
- Regenerated at every boot, after migrations, from the `SyncManifest` (data). They and the `sync_*` tables are made by the engine's `install()`, not by a migration, so a database that doesn't sync has none.
- No UDFs. They write the row as it was before each change, and the time (`unixepoch('subsec')`), into `sync_log`.
- Gated by the row `sync_ctl` in `main`. Derived writers (the `DERIVED_WRITERS` list), migrations and remote applies run in `uncaptured(fn)`, which flips `capture` in the same transaction; boot resets it.
- What the database does itself is told apart from what a person does: a child deleted with its parent, or a link cleared because its target went, is logged with the parent's table or the link's column (`gone`) and is not sent. The receiver's own database repeats it. Its last cells go to `sync_shadow`.
- The app deletes some rows by itself with their parent: a Task's own steps. The manifest says so (`by: 'app'`), and the app deletes the parent first, so these count as gone with it too.
- A Variant, a Metric or a step taken out of a form is archived instead of deleted while the database syncs, unless nobody else has it yet: another device may have logged with it, and the app only knows of its own logs. A trigger does it (`archive` in the manifest).
- Identity columns ride on every change, so a receiver can upsert a derived row it lacks.

**The stamper** assigns HLCs in log order and writes `sync_clock`. It runs before every publish, and in the same transaction before every remote apply. It goes back through the before images from the row as it is now, so a no-op delete-and-reinsert vanishes, and each cell gets the time it was last changed, not the time of the publish.

**Excluded:** the tables auth_session, api_token, push_subscription, reminder_sent, app_value, undo_snapshot, bulk_batch, op_applied (a new table for applied op ids, slice 2a) and account; the columns `account_id` (injected on apply), `habit.settled_through` and the settings keys `timeZone` and `stats.last`; derived writes (due, content-free missed and group rows, rollups, routine status, default picks, add-up totals).

CI fails on any unclassified table or column.

**Why.** One black box, no edits to 42 writer files, every connection captured, none broken.

**Rejected alternatives.**
- *Event table:* intents, and about 30 writer files emit none.
- *Drizzle wrapper:* 227 sites, whole-row writes, misses other connections.
- *Changesets:* not compiled into better-sqlite3, no HLC.
- *TEMP triggers + UDF:* tested; seed and CLI writes escape capture.
- *Diff at publish:* can't tell derived writes from user writes (keep it as a test oracle).

```ts
type TableSpec =                                  // abridged: src/lib/sync/manifest.ts
  | { sync: 'rows'; existence: 'delete-wins' | 'last-wins' | 'derived' | 'grow-only'; key: string[]; cells: string[];
      groups?: Record<string, string[]>;          // columns that compete as one, such as $schedule
      ident?: string[]; facts?: string[];         // derived rows: how to make one, and what a person did to it
      derived?: …; local?: Record<string, string>; parents?: { col: string; table: string; onDelete: 'cascade' | 'set null' }[] }
  | { sync: 'folded'; into: 'occurrence'; via: 'occurrence_id'; cell: '$entries'; … }
  | { sync: 'local'; why: string };
type SyncManifest = Record<string, TableSpec>;    // and SETTINGS, the same for the keys of settings.data
```

### D5 Identity and ordering

**Decision.**

**Device id.** `sync_meta` stores a random 128-bit `deviceId`.
- **Fork (rotate) before stamping** when the store holds a file under this device's id that this database didn't write: it is a copy of one still in use, or an older one put back. The old id becomes a peer, so nothing that reached the store is lost. Changes stamped by then keep their clocks and their old id in them, so a copy that sends the same change says the same. An `installId` isn't needed for this: of two copies, the second one to publish sees the first one's file. (A corrected wrong date comes with 3a.)

**Row ids.** Entities the user creates keep random UUIDv4. UUIDv5 (one constant ittracks namespace, the same for every account and group) is used **only for immutable natural keys:**
- occurrence `habit_id|date`, plus `UNIQUE(habit_id, date)`;
- applied entries `occurrence_id|index` and archive pauses `habit_id|start|archived`;
- upgrade option ids: `metric_id|word`;
- the client op id, minted at tap time, is sent as the idempotency key (it would key `tally` rows if they return).

**Tags, named Areas, starter Areas and template Tasks keep random ids.** Keying them by name collides after a rename. Duplicate names are allowed, and lookups pick by (created_at, id) instead of throwing (`task` has `created_at`; `tag` and `area` have no such column at cb3b309, so they need one first).

**Fixes for random ids on reads and at startup:**
- Unpromoted (unfrozen) picks stay derived, with a `{habitId, date}` seed for fill.ts's tie-break, and agree only at quiescence: the seed alone does not make them agree before that, because fill.ts's `pickTask` ranks by preferred Tags and then by each replica's own `lastDone` before it reaches the tie-break. Every user fact on an occurrence carries the plan it was made against (`freezeWith`: `variant_id`, `picks`, `extra`, `goals`) as LWW registers, so a pick that a user fact acts on is kept as a captured plan register (P9).
- fillMisses and createOccurrence use the deterministic id.
- A one-time rekey in three steps (an additive `0024`; `rekey.ts`, uncaptured; then the unique index) merges duplicate days keeping every fact (notes concatenated, entries united by path, strongest intent and highest level win; dropped rows go to `rekey_merged`), rewrites `entry.occurrence_id` and the ids in `event.data`, fills `occurrence_alias(old_id, new_id)` so queued outbox URLs and notification buttons still resolve, and clears `undo_snapshot` and `bulk_batch`.

**Clock.** HLC as a fixed-width string `<ms 12 hex><counter 4 hex>-<deviceId>`, persisted with every stamp.
- On receive: `l = max(l, l_msg, now)`.
- Changes more than `maxFutureMs` (5 min) ahead are held, never adopted, and a banner names the device. The clock never moves back: a device whose wall clock falls behind keeps stamping from its persisted clock, and takes a group offset (`offsetMs`) only when two or more peers agree.
- Register order is (hlc, deviceId, canonical value bytes), a total order even for clones.

**Causality.** Per-device gap-free `seq`, but a reader applies every verified file it has not applied, at any seq (the applied set `sync_applied`); a missing file delays only itself. Registers commute, so order matters only for FKs:
- a child whose parent is missing or deleted waits in `sync_shadow`, and is put in place when the parent comes;
- a link to a row that isn't here is empty in the app's table, and its value waits there too;
- a day's sets of a Task that isn't here wait there, and the day shows the others.

**Why.** Deterministic ids end duplicate days; HLC makes LWW mean "last edit".

**Rejected alternatives.**
- *Lamport clock:* a busy device always wins.
- *Wall clock:* skew, and whole seconds.
- *Segment `deps` vectors:* the same result, coarser blocking.
- *Ids from mutable names:* the rename collision above.

### D6 Merge and conflict policy

**Decision.**

| Data class | Policy |
|---|---|
| Plain columns | Per-column LWW; only changed columns compete |
| `settings.data` | Register per key path (manifest path patterns); `timeZone` device-local |
| Other JSON (picks, schedule, goals, choices) | Whole-value register |
| A day's entries | One `$entries` register; of two concurrent saves of a day, one wins (a known limitation) |
| Existence | Per table (`existence` in the manifest). On delete-wins tables `_del` beats concurrent edits and `_ins`; only an explicit re-insert or Undo with a higher HLC revives. Deleted rows leave app tables (reads unchanged); their cells stay in `sync_shadow`, kept in v1; from slice 5a a hub or Cloud drops old tombstones' cell values (the engine's tombstone purge) |
| Child of a concurrently deleted parent | Held in `sync_shadow`; returns if the parent revives |
| Sets of a deleted Task | Stay in `$entries` and wait in `sync_shadow`; a later save of the day keeps them, clearing the day drops them |
| Trash | `delete_after` and `archived` are ordinary registers. The sweep sends `_final`, which counts only while the deadline that won is before it and nobody has put the row back since. So a row taken out of the trash, or trashed again later, on a device that hadn't swept yet stays or comes back everywhere: nobody loses a row they asked to keep |
| Link sets | LWW-element set via `_del` |
| Derived rows | Never synced; recompute each affected habit from its earliest changed date after each change and each apply; what a person said (`$did`) never yields to what was worked out |
| Add-up counters | Ordinary registers in v1: two concurrent +1s on different devices keep one (a known limitation; tests check the loss), and tap-time op ids stop doubles. `tally` rows are deferred |
| Slips, cravings | Delete-wins rows with `_del`; fields LWW |
| Events | Grow-only; no note text |
| Unique constraints | Only PK-implied ones on synced tables, and a day's `(habit_id, date)`, which its id is made from (CI). A file with a value the database refuses is held whole and tried again; the files after it still apply |
| Ordered lists | Integer positions LWW, read by (position, id): converge, may interleave. Settings id arrays: one register, unknown ids appended |
| Undo | Device-local, just new writes; existing guards (snapshot.ts row check, bulk compare-and-set) refuse it after a remote edit |
| Unit conversion, renames | Ordinary writes; may miss a concurrent edit; warn |
| Import while synced | One captured replace batch in the same group (`Capture.replaced`), after `keepBackup('restore')`; never merged, and not Start over |

**Residual flaw:** a stale form's whole-row save reverts remote edits it was showing. **Fix:** form saves send (field, was, set) triples (slice 2b).

**Why.** Each class gets the simplest rule that converges and keeps user facts.

**Rejected alternatives.**
- *One global delete or update policy:* the classes need different rules.
- *Document CRDTs:* a second source of truth.
- *Fractional indexes and compensating-write undo now:* defer until users notice.

### D7 Storage and transport

**Decision.** Two layers:
- **`BlobStore`:** dumb, one writer per key, the only per-mode adapter.
- **`SyncLog`:** shared code for layout, segments, snapshots and status.

```ts
interface BlobStore {                           // MemoryStore | FolderStore | HttpStore
  list(prefix: string): Promise<{ key: string; tag: string }[]>;
  get(key: string): Promise<Uint8Array | 'unavailable'>;   // missing/evicted = not yet
  put(key: string, bytes: Uint8Array): Promise<void>;      // own keys; atomic; idempotent
  remove(key: string): Promise<void>;                      // own keys only
  watch?(onChange: () => void): () => void;
}
interface Envelope { fmt: 1; kind: 'seg' | 'snap' | 'part' | 'status'; codec: 'none' | 'aead';  // plaintext header line = AAD
  group: string; device: string; seq: number; part?: number; sha256: string }
// count, schema, minReader, app, hlcFrom, hlcTo and a spanning batch's `batch` are sealed (SegmentMeta); abridged
```

**Layout** under `ittracks-sync/<groupId>/`, one directory per group; only Create makes folders, and `names.ts` is the one grammar. No locks, no shared index:
- `group.json`: written once by the creator (fmt, group, codec, createdAt, kdf, wraps for passphrase and recovery key, `check`, `replaces`; no accountId). Any member may put back a lost or damaged copy with identical bytes, and nothing is written while it is missing.
- `devices/<device>.json`: sealed status (`DeviceStatus`: lastSeq, schema, app, seen, stuck, snapshotsListed, …).
- `changes/<device>/<seq>-<hash8>.seg`: plaintext envelope + AEAD(gzip(SegmentMeta line + NDJSON)).
- `snapshots/<device>/<seq>-<hash8>.snap` (sealed; names its parts) and `<seq>-<part>-<hash8>.snp` parts of at most 12 MiB of plaintext, written first.

**Rules:** write to a temp file outside the folder, then rename it in. Unparseable names (conflict copies) are never data; two hashes at one seq signal a fork. Segments close after `idleMs` (10 s), on quit, or at 5,000 changes or 4 MiB; every writer and reader cap comes from the engine's one limits record. Pull on watch, focus and every 60 s; the server bumps `syncVersion` and the client's existing 30 s timer calls `invalidateAll()` (`refreshAll` from Kit 3, slice 1b).

**Snapshots** hold all one device shares, as a SQLite database of its own: the rows of every table that syncs with their clocks, and which files they come from. It is made only of what the manifest syncs, so no password, key or sign-in can be in it. A snapshot never merges into a database in use. A device takes it in place of what it shared until then, and an older one goes through the migrations first.
- It holds nothing that hasn't been sent: with a change that is then lost with its device, a new device would have what nobody else ever gets.
- A device that can't go on by itself (files it needs are gone) sends what it has, starts over from the latest snapshot under a new id, and gets its own old files back like any other device's.
- Old segments go once a snapshot holds them. On a server, which keeps the store and is there all the time, the server does it, `graceMs` (30 days) after they came in. A device that was away for longer starts over as above. In a folder nobody keeps the store: there each device deletes its own, and only once another device lists the snapshot (`snapshotsListed`).
- A snapshot names the segments it is made of. That is how a device notices that something is gone it never got, and how one that starts from a snapshot knows that it is enough: whatever any snapshot has and it hasn't must still be there.
- No frontier, tombstone GC, `retireDays`, retirement or rebase in v1. Tombstones are kept; from slice 5a the engine's tombstone purge drops old cell values and keeps keys and clocks. Remove is a synced forget row (`sync_device`) that only changes whom the trash sweep waits for; the removed device keeps syncing.

**Bootstrap:** the latest snapshot that can be read whole, then every segment it doesn't have, then derive.

**The hub** is the ittracks server itself and a **full peer**.
- `/api/sync/v1/blobs/:key` serves a FolderStore on its disk.
- Each device key (`api_token.kind = 'device'`, minted only by in-app password enrolment) binds a device id, so the hub enforces single-writer prefixes under `ittracks-sync/<groupId>/`.
- Its own replica runs the same engine on that folder, which serves the PWA, MCP, statistics, reminders and backups.
- Self-hosted is one tenant. Cloud has one SQLite file and one store per tenant, with signup and billing turned on by config; app code reaches the tenant's DB through the `db` seam's `context()`. A hub counts its own listing for compaction and may delete a silent device's files that its listed snapshot covers.
- The hub never rejects valid segments from an active device key over plan limits, because a limit enforced at sync ingest would break convergence; suspended keys get 402 `plan_paused`, and their computers keep their changes. Abuse ceilings apply to every plan, return a retryable status and leave every replica intact.

**Why.** One format and engine; transports are swappable black boxes.

**Rejected alternatives.**
- *One whole-state file per device:* rewrites a growing file every few minutes, and has no tombstone GC.
- *A higher-level store per adapter:* duplicated layout code.
- *Snapshots as a stream of records that merges like a big batch:* a new device would compare every register of ten years one by one and work out every day again, and a second way for data to come in needs a second proof.
- *A ciphertext relay as the hub:* nothing for phones, the web or AI (possible later as `hub.role: 'relay'`).

### D8 Schema evolution

**Decision.**
- **Envelope fields:**
  - `fmt`: an unknown major means refuse the file.
  - `schema`: the writer's journal index.
  - `minReader`: `MIN_READER` beside the manifest, raised only by a breaking migration. A data table beside the journal marks `migrationCompat: 'additive' | 'breaking'` for rollbacks.
- **Reader ≥ `minReader`:** apply known columns, park unknown tables and columns in a table of their own (`sync_parked`), replay them after the upgrade. Cells are independent registers, so this converges. A new row from another version may lack a cell; it starts there as the database has it, on every device alike.
- **Reader < `minReader`:** park that device's segments, keep syncing everyone else, and show "Update ittracks to keep syncing with {device}". Nothing is dropped.
- **Older writers:** no upcasters in v1. Breaking formats ship as expand, then contract: an expand release reads both, and writers switch only when every device's status reports that release, or the server says it reads it. A server says so with every answer about its files (`READS` in `http-store.ts`: its newest migration), from the first release that syncs on, since later ones will meet servers of that one.
- **A computer ahead of its server** goes on sending. The server keeps the files, passes them to the others and takes them in once it is updated, and until then the computer says that the server is too old to show them. The Updater doesn't hold such a release back: it can't know what a release it hasn't installed needs, and nothing is lost by installing it.
- **Data migrations** never fill in a column that syncs (CI): each device would fill it from its own data, and rows from a device that isn't updated yet come without it. The app reads an empty value as what it stands for, or a column says how it is worked out (`derived`). Changing a column group's members is breaking (CI). CI checks that migrate-then-merge equals merge-then-migrate.
- **Downgrade guard:** refuse a DB whose journal holds migrations the binary lacks (Drizzle 0.45.4 skips silently), take a `pre-update/` `sqlite.backup` snapshot (named in `last.json`) before migrating, where a failed copy aborts the boot, and read `migrationsDir` from config (which fixes export.ts's `schema: 'unknown'`). Pruning keeps the three newest snapshots and never the one `last.json` names; that is safe while synced, because a restored copy forks and everything it published is in the store. The guard is per preset: the `desktop` preset stays strict (a binary refuses any newer DB); the `server` preset (Docker, hub, Cloud) may open a DB whose extra migrations are all `migrationCompat: 'additive'` and at most one release ahead, for Cloud rollbacks and the N−1 CI boot.
- **Order:** no update order is assumed; held files and expand-then-contract keep mixed versions safe. Sync needs the rekey version (2a).

**Why.** Additive releases keep mixed groups syncing; breaking ones stop safely.

**Rejected alternatives.**
- *Refuse a whole file on any newer schema:* every additive migration stalls the group.
- *Buffering without `minReader`:* meaning changes would apply wrongly.
- *A central migration owner:* not needed.

### D9 Security per mode

**Decision.**
- **Embedded server:** 127.0.0.1 with a Host allowlist (DNS rebinding); exact `ORIGIN` keeps CSRF on, plus an Origin check on mutating `/api` calls; `auth: local` (implicit account); the server seeds a launch-scoped session at boot from the hash of a token the shell keeps in memory (`auth: local { sessionHash }`, expiring at boot + `LOCAL_SESSION_MS`), and the shell sets the cookie with `session.cookies.set` in a persistent partition before the first `loadURL`, so there is no launch route and browser tabs never hold it; `/setup`, `/login` and `/logout` answer 404, and a request without the cookie gets 401; MCP uses API keys; same-user malware is out of scope, stated.
- **Electron:** sandbox, context isolation, no preload, CSP header; navigation locked, external links via `openExternal`; no URL scheme in v1 (deep links are listed under Possible later, in the Roadmap); a cookie-authenticated `/q/` GET that would log needs `Sec-Fetch-Site` same-origin or none, otherwise a confirm page; fuses RunAsNode, NODE_OPTIONS and inspect off, asar integrity on, cookie encryption off in v1 (the one cookie is a session cookie set at every launch), turned on with the first persistent secret cookie, a direction that only encrypts on write.
- **At rest:** plain SQLite plus OS disk encryption. Sync secrets are never stored in the DB or backups. In v1 they live in a 0600 `secrets.json` beside the database, outside the backups folder, which the server reads through `SecretReader` (implemented by `fileSecrets`). On macOS an ad-hoc signed build has no stable designated requirement, so the system cannot tell one build from the next ([Apple DTS](https://developer.apple.com/forums/thread/795739)) and keychain access would not carry over between builds (UNVERIFIED for safeStorage's own item): one more reason for the file. Async safeStorage is the later swap-in behind the same interface; only it would bring the Linux `basic_text` warning (`weak-keyring`), a key lost from the keyring (`key-lost`) and the `credential` message over the MessagePort.
- **Folder:** a random 256-bit data key per group; AES-256-GCM through an async WebCrypto `Codec` in `src/lib/sync/` (body = nonce ‖ ciphertext ‖ tag; KDF parameters as data) over segments, snapshot manifests and parts, and status files, with the plaintext envelope as AAD. The key is wrapped in `group.json` by a scrypt key (`@noble/hashes`, N = 2^17) from a passphrase of at least 15 characters that is not on the bundled common-password list, and by a recovery key (`ITK1-` plus 7 groups of 4 Crockford Base32 characters: 128 bits and a 12-bit checksum). No key rotation in v1: a new passphrase or a lockout is Start over. The file format and the crypto specification are written separately, with `test/vectors/` as the tie-breaker. Names, sizes and timing still leak.
- **Hub:** TLS, revocable device keys (`api_token.kind = 'device'`, from in-app password enrolment), `codec: 'none'`. Until slice 4 the own server is private: only devices on its private Tailscale network (tailnet) reach it (phones need the Tailscale app then). The login throttle, the session hardening and the server preset's `/q/` fetch-site rule that a public server needs wait for slice 4.
- **Cloud:** server-readable (disclosed; to be confirmed before work on the hosted hub starts), encrypted volumes and backups. No E2EE: it would remove the PWA, phones, reminders, restorable backups and server-side AI; E2EE users choose Folder and keep AI via desktop MCP. Slips and cravings are probably special-category health data under the GDPR (Art. 9; UNVERIFIED).

**Why.** Exposure is closed by config; encryption is a `codec` parameter.

**Rejected alternatives.**
- *No auth on loopback:* any local process or rebinding page gets in.
- *A plaintext folder in v1:* it drops folder encryption from the start, and puts health data with a third party.
- *A passphrase-derived data key:* changing the passphrase means re-encrypting everything.
- *MCP via `ELECTRON_RUN_AS_NODE`:* needs RunAsNode. v1 uses the system Node plus a discovery file.

### D10 First shippable slice

**Slice 0 (a spike of 4–8 days):** the wrapper in an Electron 45 utilityProcess; native modules on six OS/arch targets; a form POST passes CSRF; a Notification fires (on macOS the ad-hoc build's result is recorded) and Web Push status is recorded; size, RAM and cold start measured.

**Slice 1: "ittracks Desktop, Local". It proves:**
1. Zero-question install and logging on macOS arm64 + x64 (dmg + zip, ad-hoc signed), Windows x64 NSIS and Linux x64 deb, as an unsigned `1.0.0-beta.N` technical preview. For the public 1.0 (slice 1c) only the NSIS installer can gain a signature, from SignPath Foundation (Signing, below). The deb notifies instead of auto-updating until a signed apt repository exists, and AppImage comes later. Releases are immutable from slice 1.
2. The unchanged server runs behind `ServerConfig`.
3. Data survives updates: pre-migration snapshot, downgrade guard, single instance plus lock file, graceful quit.
4. Reminders without HTTPS on all three OSes: `dueBetween(src, from, to)` plus the `host` sender, tray while on. On a Mac the user allows notifications once, when macOS asks at the first notification (D1).
5. MCP reaches the desktop: stable port, key, discovery file.

**Must be in it:** `ServerConfig` as the only input (`migrationsDir` read by hooks and export.ts, `server-build/`, a 50M body limit); the wrapper protocol; local auth with the boot-seeded session and the Host/Origin guard; stop functions; injected reachability instead of `navigator.onLine`; `offlineCache` and `notify` parameters; Windows backup paths; the first-run banner (the `Step` renderer arrives in slice 3a); Start at login, offered once when the first reminder is switched on, on Windows (NSIS, `app.setLoginItemSettings`) and Linux (`~/.config/autostart/ittracks.desktop`) only (about 1 day); the release pipeline.

**Must NOT be in it:** triggers, `sync_log`, HLC, device ids, segments, stores, encryption, the hub, Cloud or billing, `askDevices`, a login screen, a custom protocol, node:sqlite, a Mac App Store build. Capture with no reader grows untested, and the first sync starts from a baseline snapshot.

**Slice 2 splits in two.** 2a, deterministic data, ships to Docker at once (it fixes today's duplicate days) behind migration tests. 2b, the engine, ships dark, opening with a time-boxed sync spike (three tables, `MemoryStore` then a minimal `FolderStore`, P1 only):
- (2a) `UNIQUE(habit_id, date)` plus the three-step rekey;
- (2a) option ids and seeded picks;
- (2a) tap-time op ids as idempotency keys, fixing doubled offline +1s (`tally` deferred);
- (2b) a `derive` module;
- (2b) manifest, triggers, stamper, kernel and the ALS-backed `db` seam (`context()`), with `capture=0`;
- (2b) field-patch form saves, snapshots and the stale-replay guard.

**Slice 2b's exit gate is the proof harness.** fast-check in Vitest runs N in-memory replicas (real schema, triggers, kernel, v1 actions) over an adversarial `FolderSim` that delays, reorders, duplicates, truncates, evicts, conflict-copies, rolls back, clones, skews clocks, crashes between steps and mixes schemas. Properties:
- The harness properties P1–P9 and D (equal projections; snapshot plus tail equals replay; no fact lost; no apply aborts; monotonic HLCs; idempotence; integrity; no duplicate natural keys; stable default picks; equal derived rows at one instant). It must be green on every PR and on seven nightlies in a row.
- The gate is sized to a "Sync v1" box that lists what slice 3b ships (the `SHIPPED` profile); built but unshipped features run only nightly.

**Later slices.** 1b: Kit 3. 1c: the public 1.0, its NSIS installer signed by SignPath Foundation if approval comes in time (otherwise unsigned), plus Report a problem (crash dumps, a report zip, `zip.ts` moved to `src/lib/zip.ts`; 2–3 days) and Add to Claude Desktop (the `ittracks.mcpb` bundle, built and attested in CI; 2–3 days). 3a: sync plumbing; 3b: folder transport, with clipboard hardening for the recovery key (`copySecret`; 1–2 days). Computers come first: 3b follows 3a, then 4; the order can be revisited. H: HTTPS go-live, private through Tailscale until 4 (in parallel, before 4). 4: self-hosted hub, with phones through the PWA; the login throttle, session hardening and `/q/` fetch-site rule for going public, which needs a domain then; and Move (one group continues across stores; about 4–7 days, estimate). 5a: Cloud closed beta, which needs a domain too; 5b: Cloud launch with entitlements from a billing provider behind `BillingProvider`.

**Why.** Each slice ships whole; later ones add code without rewriting.

**Signing.** Slice 1 ships as an unsigned technical preview to about 20 testers. The desktop app needs no domain (the appId is in Names).
- **macOS:** no Apple Developer Program. Builds stay ad-hoc signed (`identity: "-"`) and are never notarized. Gatekeeper blocks the first launch, and again after each manual update (slice 1c); the user allows it each time under System Settings › Privacy & Security › Open Anyway, because macOS Sequoia removed the Control-click override ([Apple](https://developer.apple.com/news/?id=saqachfa)). An update the app installs itself carries no quarantine flag, so Gatekeeper doesn't block it; reminders work once the user allows notifications (D1). The Mac App Store stays excluded. Apple signing is revisited if Mac users ask for auto-update.
- **Windows:** no Microsoft Store; the NSIS installer is the only build. Once an unsigned NSIS release has shipped (SignPath's condition that a project "must already be released in the form that should be signed", [SignPath](https://signpath.org/terms)), the project applies to SignPath Foundation: free, with "SignPath Foundation" as the publisher; each release is approved in SignPath's portal, and `NsisUpdater` pins that publisher name. SignPath's terms forbid signing upstream binaries with the project's subscription but allow them unsigned inside a signed installer, so Electron's DLLs and the prebuilt native modules ship unsigned; whether Electron's main executable, renamed, counts as the project's own build, and whether Smart App Control then runs the app, are UNVERIFIED (a VM check in slice 1c records whether Smart App Control runs it). There is no paid fallback certificate. Until SignPath signs, or if it declines or approval lags, the installer stays unsigned: SmartScreen shows "Windows protected your PC" (More info › Run anyway, [UW–Madison KB](https://kb.wisc.edu/hd-cps/144696)), and Smart App Control blocks it with no per-app override ([Microsoft](https://support.microsoft.com/en-us/topic/what-is-smart-app-control-285ea03d-fa88-4d56-882e-6698afdb7003)), so testers and early users need Smart App Control off or in evaluation mode. The public 1.0 may therefore ship with an unsigned Windows installer.

## Names

| Name | Meaning |
|---|---|
| `local`, `folder`, `hub` | Sync modes; Cloud = `hub` at the Cloud URL, self-hosted hub = `hub` at the URL of the user's own server |
| `desktop`, `server` | Presets (bundles of `ServerConfig` values) |
| `zeroQuestion`, `askDevices`, `Step` | Onboarding flows and their steps (data); `zeroQuestion` is the first run |
| appId `io.github.ittracks.desktop` (dev and e2e builds add `.dev`) | Bundle id and Windows AppUserModelID, frozen at 1.0.0; built on the GitHub address because the desktop app needs no domain. 1.0.0-beta.1 had `io.github.b4ytimur.ittracks`; the Windows installer keeps the GUID made from it (`nsis.guid`), so a new version replaces that one |
| Shell, wrapper, `ServerConfig` | Electron main; the utility-process entry; the server's only input |
| `SyncManifest`, `TableSpec` | Classification data that generates the triggers |
| Capture, stamper, kernel, deriver | Triggers → `sync_log`; HLC assignment; merge and apply; recompute derived rows |
| `SyncLog`, `BlobStore` (`MemoryStore`, `FolderStore`, `HttpStore`), codec | Shared layout; per-mode adapter; `none`/`aead` |
| `sync_meta`, `sync_ctl`, `sync_log`, `sync_clock`, `sync_shadow`, `sync_wait`, `sync_parked`, `sync_applied`, `sync_ready`, `sync_outbox`, `sync_device` | Ids, config and cursors; the capture flag; captured changes; register clocks; values that can't be in the app's tables now (deleted rows, orphans, waiting links and sets); the rows those wait for; what only a newer version knows; applied files; stamped changes not yet sealed; sealed files not yet put; forget rows |
| `$entries` (`tally` deferred) | An occurrence's entries register |
| `group.json`, `devices/`, `changes/`, `snapshots/` | Folder files under `ittracks-sync/<groupId>/` |
| Device id, group id, fork | Replica; group; rotating to a new device id |
| HLC, register, tombstone (`_del`), applied set, forget row | Clock; (value, hlc, device) cell; existence register; files a replica has applied; the synced record behind Remove |
| `fmt`, `schema`, `minReader`, expand-then-contract | Envelope version; journal index; oldest allowed reader; how breaking formats ship |
| Derived; proof harness (`FolderSim`, P1–P9 and D) | Recomputable, never captured; the gate before sync ships |

## Roadmap

Order: 0, 1, 1b, 1c, 2a, 2b, 3a, 3b, 4, 5a, 5b. H runs in parallel and must finish before 4. Runtime upkeep runs alongside from slice 1 on. Five features are scheduled in their slices: Start at login in 1, Report a problem and Add to Claude Desktop in 1c, clipboard hardening for the recovery key in 3b, Move in 4. What is not planned is listed under *Possible later*. Effort: focused days for one developer, estimates.

**Order after 3a: computers first.** 3b comes next, then 4; H runs in parallel before 4. The order can be revisited: slice 4 needs 3a's plumbing (`FolderStore`, `names.ts`, `groups.ts`, the shell's `call`/`reply`, the Sync line, the step renderer and the `SYNC_PROBLEMS` surfaces) but none of 3b's folder transport, so H, 3a and 4 could run before 3b, with Move then waiting for 3b. The hub reuses the 2b engine and is the only route to phones. The smallest setup for a single user is H on today's Docker server, with phone and desktop as browsers and no sync code.

### Slice 0 · Spike: a runnable desktop build
**Goal.** The unchanged server runs in Electron 45 on every target, and each unknown gets a measured answer.
**Scope.**
- Day 1–2: `npm run desktop` opens a window on the unchanged server on a developer's computer.
- A `desktop/` skeleton: shell, a wrapper in a `utilityProcess`, `127.0.0.1:<port>`, configuration from the environment only.
- Unsigned CI builds for six targets, plus a probe for ESM from asar, CDP on fused builds, the fuse override, AppArmor, what Smart App Control does to an unsigned build, and whether macOS asks again for folder access (Files and Folders, iCloud Drive, a cloud-storage folder) after one ad-hoc signed build replaces another (UNVERIFIED: the ad-hoc signature may tie the grant to each build).

**Out of scope.** Installers, signing, updater, local auth, server changes. **Deliverables.** Runnable builds, `budgets.json` baselines, and a fallback chosen for each check. **Results:** [Desktop spike results](desktop-spike-results.md).
**Acceptance.**
1. On all six targets the probe reaches `ready` with better-sqlite3 13.2 and argon2 loaded in the utility process, with no rebuild.
2. A form action saves. The same POST with `Origin: http://evil.example` gets 403.
3. A logged habit survives relaunch. A graceful quit (SIGTERM, or `taskkill` without `/F`) leaves `-wal` empty within 3 s.
4. Notifications are checked by a script and by a person. On Windows the test creates its own Start Menu shortcut with `System.AppUserModel.ID` set to the appId (PowerShell `IShellLink`, or a throwaway unsigned NSIS) and asserts the Notification `show` event. On Linux it runs a stub `org.freedesktop.Notifications` service under `dbus-run-session` and asserts the call. A person confirms the toast is visible on one physical machine per OS. The result with the ad-hoc signed macOS build is recorded.
5. Installer size, cold start (≤ 1.5 s) and PSS (≤ 400 MB) are recorded for each target.
6. On a Windows 11 VM with Smart App Control on, the unsigned build's result is recorded (expected: blocked). It sets slice 1's rule for Windows testers.

**Depends on** nothing; **Effort** 4–8 days (the shortcut and the D-Bus stub add up to a day).
**Proves.** D1 and D2 hold on real machines.
**Stop and rethink if** a native module fails on a tier-1 target, cold start passes 3 s, or PSS passes 500 MB. Then reopen Tauri, or a service plus the PWA.

### Slice 1 · Desktop Local, technical preview
**Goal.** One-click install and question-free logging on three OSes for about 20 testers, with data that survives updates.
**Scope.**
- Server: `ServerConfig`, `boot.ts`, the `db` seam, `server-build/`, reachability, `dueBetween` with the `host` notifier. Docker Host checks stay opt-in: `allowedHosts` is `'any'` until `ALLOWED_HOSTS` is set, and the first Docker release notes announce the variable.
- Security: the boot-seeded session (`auth: local { sessionHash }`, expiry boot + 10 years, one constant, `LOCAL_SESSION_MS`), guard, CSP, fuses and MCP server proof. Shell: window, tray, ports, paths, lock, quit and fatal dialogs, and a fixed `toastActivatorClsid` set before the first notification.
- Reminder buttons pass the guard as a normal same-origin request: the shell's action call carries `Origin: ORIGIN`, or a fallback `notifyAction` message from the shell over the MessagePort runs it as the app actor with source `reminder`. There is no bypass.
- Restore made safe on the server. The import action writes `ittracks-before-restore-<UTC>.db` (through `.partial`, then rename) to `backupsDir`, in both presets, before it deletes any row, and refuses the import if that copy fails. The shell's `will-download` rule allows downloads from ORIGIN and `blob:` URLs that ORIGIN pages created, saves them through the native dialog (defaulting to Downloads) and cancels the rest. The **Backups** line under Settings › Data lists these files.
- The release pipeline and Updater; the pre-update snapshot, downgrade guard and `lastGood`; the first-run banner.
- Reminders on all three OSes. On macOS the ad-hoc signed app has Allow notifications off until macOS asks, which it does with the app's first notification, and that notification shows silently (slice 0). So switching on reminders sends a "Reminders are on" notification, and the first real reminder finds Allow answered. The app never treats the `show` event as proof that a banner appeared.
- Start at login, offered once when the first reminder is switched on: Windows (NSIS, `app.setLoginItemSettings`) and Linux (`~/.config/autostart/ittracks.desktop`) only. It is not offered on macOS, where login items need a signed app ([Electron](https://www.electronjs.org/docs/latest/tutorial/code-signing)), so Mac reminders fire while the app is open.

**Out of scope.** D10's "must NOT" list, signing, AppImage, Windows and Linux arm64. MCPB and Report a problem (with the `zip.ts` move) come in 1c. **Deliverables.** `1.0.0-beta.N` for macOS arm64 and x64 (ad-hoc signed), Windows x64 NSIS and Linux x64 deb, with Docker built from the same build. Windows testers are recruited with Smart App Control off or in evaluation mode, and the download page says the preview can't run where Smart App Control is on.
**Acceptance.**
1. On clean `macos-26`, `windows-2025` and `ubuntu-24.04` runners, each artifact installs silently and opens Today at `http://127.0.0.1:<saved port>/` without `/setup`. It saves a habit and quits within the Quit budget (≤ 3 s; the shell's `QUIT` timing record allows 12 s at worst) with exit code 0, which means the server exited cleanly (3 means the shell had to kill it), and an empty `-wal`.
2. NSIS updates from vN to vN+1 from a local feed and keeps the data, a `pre-update/` snapshot and the schema. While no previous release exists, the test builds vN from the same commit as `X.Y.Z-updatetest.1`. `schema-future.db` is refused and left unchanged. The macOS preview smoke launches without quarantine and asserts that `spctl` rejects the build, so the download page's steps stay true.
3. With the window closed, a due habit raises a notification on Windows and Linux, and its Done button works. On macOS, switching on reminders brings macOS's Allow question, and with Allow on, a hand check on a physical Mac sees the banner (CI runners can't grant the permission). The security suite accepts a notification action sent exactly as the shell sends it, next to the cross-site 403 cases. An E2E test fires the Notification `action` event. On Windows, a toast left in the notification centre from the previous run still activates the app.
4. From `127.0.0.1:<other port>`, a form POST and a `no-cors` fetch get 403, and `Host: evil.test` is refused. A request without the partition cookie gets 401. A session is still valid after 31 days.
5. With the saved port taken, the app falls back and the MCP script follows the discovery file. A process squatting on the port gets no key.
6. Data survives a reinstall, the unchanged `docker-compose.yml` still works, and a hand install on one physical machine per OS succeeds. In Docker, an unlisted Host is accepted while `ALLOWED_HOSTS` is unset and refused once it is set.
7. Restore writes `ittracks-before-restore-<UTC>.db` to `backupsDir` before any row is deleted, and refuses the import when that copy fails (a read-only `backupsDir`). Cancelling a download dialog during Restore changes nothing. Every Settings export saves through the native dialog, and Settings › Backups lists the new file.
8. On Windows and Linux, switching on the first reminder offers Start at login once. Accepting it registers the login item (NSIS) or writes `~/.config/autostart/ittracks.desktop` (deb), and after the next login the app runs hidden. The macOS build never offers it.

**Depends on** 0; **Effort** 38–56 days (Start at login about 1). No domain is needed: the appId is `io.github.ittracks.desktop`, which 1.0.0 freezes.
**Proves.** The unchanged server works as a desktop product (D10 items 1–5, minus Mac self-updates, which stay out while the Mac app is ad-hoc signed; the Mac app only says an update exists).
**Stop and rethink if** the slice passes 60 days, or testers stop logging and ask for phones. Then revisit the order after 3a and move H, 3a and 4 ahead of 3b.

### Slice 1b · SvelteKit 3
**Goal.** Move to Kit 3 before any sync code exists.
**Scope.** Kit ^3, adapter-node ^6, Vite 8, TypeScript 6 and the module renames Kit 3 brings (for example `invalidateAll` to `refreshAll`); `paths.origin` stays unset. **Out of scope.** Behaviour changes. **Deliverables.** One release.
**Acceptance.**
1. Every suite passes with unchanged assertions, and the cross-site tests still get 403 without `csrf.checkOrigin`.
2. A desktop on a fallback port passes CSRF.
3. NSIS updates from the slice 1 release.

**Depends on** 1; **Effort** 3–6 days.
**Proves.** Sync code is written once, on the current framework.
**Stop and rethink if** it passes 10 days. Then pin Kit 2.70.x until after slice 3b; 2a then ships on Kit 2.

### Slice 1c · Desktop 1.0, public
**Goal.** The public 1.0 on three OSes with the appId frozen, without paid signing. The Windows installer is signed if SignPath Foundation has approved in time; macOS stays ad-hoc signed (Signing, in D10).
**Scope.**
- macOS stays ad-hoc signed (`identity: "-"`) and is never notarized. Gatekeeper blocks the first launch; the user allows it under System Settings › Privacy & Security › Open Anyway, and again after each manual update, as the download page says (no Control-click override since macOS Sequoia, [Apple](https://developer.apple.com/news/?id=saqachfa)). The Mac updater swaps the app's own bundle, and is `notify` where it can't (Signing, in D10). The Mac app has reminders once the user allows notifications (slice 1), and it has no Start at login.
- Windows ships the NSIS installer only; the data stays in `%LOCALAPPDATA%\ittracks` (non-roaming, so a roaming profile never copies the database or `secrets.json` to another PC), which the uninstaller keeps (`deleteAppDataOnUninstall: false`).
- The SignPath Foundation application, sent once slice 1's unsigned NSIS has shipped, because SignPath signs only a project already released in the form to be signed ([terms](https://signpath.org/terms)). The terms also ask for a code signing policy and a privacy statement on the project's website. Both live in the repository docs (or GitHub Pages); the privacy statement says nothing is collected, update checks go to GitHub, and spellchecker dictionaries come from a CDN. Once approved, the installer and the project's own executables are signed, while upstream binaries (Electron's DLLs, the prebuilt native modules) ship unsigned because SignPath's terms forbid signing them with the project's subscription (risk 14); each release is approved in SignPath's portal, and `NsisUpdater` pins the publisher name "SignPath Foundation". There is no paid fallback: if SignPath declines or approval lags, the NSIS installer stays unsigned, SmartScreen shows "Windows protected your PC" (More info › Run anyway), and Smart App Control blocks it with no per-app override ([Microsoft](https://support.microsoft.com/windows/smart-app-control-faq-285ea03d-fa88-4d56-882e-6698afdb7003)). 1.0 may then ship unsigned on Windows.
- A Settings › Data action, "Delete all ittracks data on this computer", which confirms, stops the server and removes `dataDir` and backups.
- Report a problem: crash dumps, the report zip, and the `zip.ts` move to `src/lib/zip.ts`. Dumps go only through the private channel, GitHub private vulnerability reporting.
- Add to Claude Desktop: CI builds and attests the MCPB bundle `ittracks.mcpb`, and Settings › AI assistants › **Add to Claude Desktop**, next to the stdio snippet, writes it where the user picks with the shell's `saveFile`, then `revealPath` shows it so the user opens it with Claude Desktop. `saveFile` therefore arrives in 1c; Report a problem's zip, which the main process builds, goes through the same Save dialog code without crossing the MessagePort to the server.

**Out of scope.** Apple notarization, the Microsoft Store, Mac App Store, Flathub, an apt repository. **Deliverables.** `1.0.0`, with the appId frozen, and `ittracks.mcpb`.
**Acceptance.**
1. On a clean macOS 15 arm64 machine, a person follows the download page's Open Anyway steps and reaches Today. On a `macos-26-intel` runner the smoke launches without quarantine and asserts that `spctl` rejects the build, so those steps stay true.
2. On macOS, 1.0.0 in /Applications says 1.0.1 is out and links the download; 1.0.1 installed over it keeps the data. The NSIS 1.0.0 updates itself to 1.0.1 and keeps its data.
3. After the NSIS uninstaller runs, the data is still in `%LOCALAPPDATA%\ittracks`. "Delete all ittracks data on this computer" removes it, backups included, after its confirmation.
4. `gh attestation verify` passes for every asset, `ittracks.mcpb` included.
5. Once SignPath approves, on a Windows 11 VM with Smart App Control on, the signed NSIS build reaches Today, and `Get-AuthenticodeSignature` reports Valid, with SignPath Foundation as the publisher, for the installer and every PE file in the installed folder except the upstream files on `check-package.mjs`'s allowed-unsigned list (risk 14). If Smart App Control blocks the app because of those unsigned files, the result is recorded and the download page says the app can't run where Smart App Control is on. Until then, the download page says the installer is unsigned and can't run where Smart App Control is on.
6. The repository docs hold the code signing policy and the privacy statement before the SignPath application is sent.
7. After a forced crash, the "closed unexpectedly" notice offers the report zip (versions, OS, two newest redacted logs). Utility-process dumps are off by default, dumps are capped at 50 MB, and the copy names GitHub private vulnerability reporting as the only channel for dumps.
8. **Add to Claude Desktop** saves the attested `ittracks.mcpb` through `saveFile` where the user picks, and `revealPath` shows the saved file; the app does not open it itself.

**Depends on** 1, ideally after 1b; **Effort** 6–9 days (delete action and privacy statement 2–3, Report a problem 2–3, MCPB 2–3), plus 2–4 for SignPath signing once it approves. SignPath's approval time does not hold the release.
**Proves.** The app ships publicly on three OSes without paid signing. Windows runs where Smart App Control is on once SignPath signs it; macOS needs Open Anyway at the first launch and after each manual update.
**Stop and rethink if** SignPath declines. Then the NSIS installer stays unsigned (there is no paid fallback certificate), and the download page keeps the Smart App Control note. Revisit Apple signing if Mac users ask for auto-update.

### Slice 2a · Deterministic data (shipped to Docker too)
**Goal.** End duplicate days and doubled offline +1s for every user, with no sync code.
**Scope.**
- An additive `0024`, then the three-step rekey: `occurrence_alias`, `rekey_merged`, then `UNIQUE(habit_id, date)`.
- UUIDv5 keys in one constant namespace, tap-time op ids, child-set saves that send the ids they loaded, seeded picks.

**Out of scope.** Triggers, HLC, `tally`. **Deliverables.** One release for Docker and desktop.
**Acceptance.**
1. A fixture with a duplicate (habit, date) boots to one row that keeps the done fact; the other goes to `rekey_merged`. P7 and P8 hold, and a second boot changes nothing.
2. Outbox items, drafts and notification buttons that use old occurrence ids reach the merged day.
3. Two offline +1s count twice. A +1 that was applied but never answered counts once.
4. Every journal index from 0000 to 0023 migrates and boots. Data migrations are byte-equal on clones, and the `decade` rekey takes ≤ 60 s.

**Depends on** 1b, or 1b's stop rule (then it ships on Kit 2.70.x); **Effort** 8–12 days.
**Proves.** Ids are deterministic, which sync needs, and Docker users benefit at once.
**Stop and rethink if** any fixture loses a user fact.

### Slice 2b · Sync engine, dark
**Goal.** The engine converges under adversarial conditions before anyone can switch it on.
**Scope.**
- A spike capped at 8 days: two replicas over `MemoryStore`, then a minimal `FolderStore`, on three tables, against P1. It freezes `SyncDb`, `Capture`, `SyncLog` and `Codec`.
- Manifest, triggers, stamper, HLC, kernel, deriver, forks, outbox, snapshots, field-patch saves and the stale-replay guard.
- The proof harness (`FolderSim`, P1–P9 and D, named scenarios), and capture checked against a diff.

**Out of scope.** UI, keys, the hub, the tombstone purge (5a), `tally`. **Deliverables.** The engine, shipped with `capture = 0`.
**Acceptance.**
1. The spike stays within its cap and freezes the four interfaces.
2. `SHIPPED` is green on every PR and on seven nightlies in a row.
3. Capture matches the diff for all 32 v1 actions, every form writer and `seed-demo.mjs`.
4. Named scenarios pass: a removed device still publishing, a file-copy restore, a stale editor, and `remove_slip`, `unslip` and `removeCraving`, checked by P3 ("a removed row never returns").
5. Capture adds ≤ 20% per write, applying 5,000 records takes ≤ 1 s, and `local` mode writes no `sync_*` row.

**Built so far.** In `src/lib/sync/` (the engine, which knows neither Node, Drizzle nor the app) and `src/lib/server/sync/` (its database adapter, `FolderStore` and the tests). Only boot uses it, for a database that is in a group, and nothing in the app puts one in a group yet; `dark.test.ts` holds both.
- The manifest for every table, column and setting. `manifest.test.ts` compares it with the migrated schema, so a migration that adds a column fails CI until it says how the column syncs.
- Capture for every table that syncs, stamper, HLC, kernel, outbox, applied set and codec `none`.
- Every table that syncs row by row, with Trash, Undo, archive instead of delete, and sets whose Task is gone. The operations on them are made from the manifest, so a table that joins it is in the harness with no code of its own.
- The proof harness. Random histories on two or three devices with delays, reordering, cut and unreadable files, clocks up to a day wrong and crashes must end equal on every device, and equal on one that reads every file at the end (P1, P6, P7). A device may also send only what someone did there: a change nobody made fails the run. `SIM_RUNS=2000 npx vitest run src/lib/server/sync/sim` runs more of them, and `SIM_SEED` others.
- `npm run test:sync`, in CI: every server test of the app runs again with capture on and a second database that follows, and after each test the two must hold the same. This is capture checked against a diff, over whatever the app's own tests write (acceptance 3).
- What a person said about a day apart from what the app judged. `status`, `finished_at` and `level` travel as one cell, `$did`, and only as a person set them: a Done, a skip, and that an Undo took them back. Writes that follow from other data (a missed day, a group's day, today's plan) go through functions marked with `worksOut` (`worked-out.ts`), and are never sent. A new function that judges or plans days has to be marked too; the replay above fails when it isn't.
- What the app carries over by itself once something is due: a repeating to-do comes back the day after it was ticked, and Stats makes its first boards. Every device does the same from the same rows, whenever it is next opened, so these writes go through `carriesOver` (`Capture.carried`). They are sent, but count as made right after what the rows they come from held. So what a person did since stands, also on a device that hasn't heard of it, and of two devices the one that knew more wins. `pages.test.ts` opens every page of the app and fails when one sends something in a person's name. What can be worked out when it is read isn't saved at all: the day a repeating to-do stands for when nobody ticked it.
- The deriver (`days.ts`). After a change here or a merge it puts the days that may come out differently back to what people said, and settles them with the app's own rules (`today.ts`, `rollup.ts`). It goes back no further than the first day whose plan, pause or log differs, so on ten years of data a log takes 0.3 s and a vacation 0.2 s. A Done goes with the plan it was done against, so a target changed meanwhile elsewhere doesn't judge it again. A routine logged on a day its plan has nothing for goes with an empty one: it is judged from the habits in it, and no other device would come to that day by itself. The days of the routines a habit is in are judged anew with its own, and so are those of the habits that follow it. A restored backup has its days as the app had them when it was made, so after a restore all days are worked out again.
- The days a habit was in the archive (`habit.away`). They count as a pause, so a device that hears later that a habit was archived takes back the misses it had counted since.
- The event log. Rows are only added (`existence: 'grow-only'`): while sync is on a delete does nothing, so a restored backup adds the events it has and takes none away. Each event has an id of its own (`uid`, which migration 0038 and the import of an older backup work out alike) and the clock it was sent with (`hlc`). What came last on a day goes by that clock, and by `seq` among events not sent yet. Undo looks at the log too: a one-tap Done keeps a fingerprint of the log it left, and an Undo that isn't told how the day was logged empties the log only while it still matches.
- Copied databases. In the random histories a device's database is also copied to a second one, or an older copy is put back; each goes on under an id of its own and ends up with everything that was sent.
- Snapshots, and joining from one. In the random histories devices keep snapshots and new ones start from them halfway; each must end with what a device has that read every file (P2). 58,000 days with 234,000 entries take 1.7 s to put in one and 4 s to start from.
- What it costs (`cost.test.ts`), on a year of days for saves and ten years for the rest. Recording adds about 5% to what people do in the app, and under a millisecond to a save. 500 changes go out in 0.5 s and 5,000 come in within about 1 s, with the days that follow from them worked out again. A machine that is slower at plain work in a database gets that much more time.
- The stale-replay guard (`core/waited.ts`). A save that waited says for how long, by the phone's own clock (`src/lib/waited.ts`), and the server counts back from its own. It counts as made then: a Done at 08:00 that arrives at 18:00 was done at 08:00. It is refused when the event log has something newer about what it would write: how the day stands, the note, a Slot's Task. The event log syncs too, so this holds for one server with several browsers as well as for a hub.
- Field-patch saves. A habit's and a Task's page send each line with what it was, and are asked when it changed elsewhere. A page keeps what it was as it showed it (`known.ts`): what another device changed isn't taken over with the answer to some other line's save, or the page would later write over it without asking.
- `nightly.yml`: 4 × 1,000 random histories nobody has run before, of each kind, and the costs against their budgets.
- Devices on two versions of the app (D8). The older one uses what it knows of a file and sets the rest aside in `sync_parked`; after its update it has the same data as the others and sends nothing again. Of a cell it doesn't know it still keeps when it was written, where any later write brings a row back. In the random histories one version lacks a table, columns and settings, and each device is updated at some point. What is sent as one value (a column group, a day's sets) can't change without raising `MIN_READER`, and a migration can't fill in what syncs; `manifest.test.ts` holds both.
- The same histories with the whole app on every device (`app.test.ts`): people log, skip, plan, move, pause and open Today, and in the end every device must show the same Today and the same days, with the same Undo (P9). With one device, sync must change nothing at all.

**Still to build.** Nothing but seven green nightlies in a row. The histories over real folders and status files wait for 3b: a server does without them.

**Known differences.** Some of what the app does on one device depends on the order things happened in, or on whether Today was opened that day. With sync on, the data alone decides: a routine that ignores unlogged days has a day exactly where enough in it was done or skipped, whether Today was opened then or not, a log that falls short on a day that was paused later is skipped rather than missed, and a day opened again by Undo goes when its plan has moved off it since, or gets the Variant that is due by now.

**Depends on** 2a; **Effort** 40–60 days, the least certain estimate.
**Proves.** One engine is correct on its own and behind any store.
**Stop and rethink if** the spike passes 16 days, or the nightlies still fail after four weeks. Then fall back to one server with every device as a browser.

### Slice 3a · Sync plumbing, dark
**Goal.** Everything every transport shares works behind a store, ready for 3b (folder, next) and then 4 (hub).

**Built so far.** In `src/lib/server/sync/`:
- The engine inside the app (`service.ts`). A database in a group holds the engine's tables, and in them which group it is, whose data syncs and where the group's files are. Boot stops recording before an update changes the tables and starts it again after, so what a migration writes is nobody's change; then the engine runs until the server stops. In a database that is in no group there is no table, no trigger and no timer.
- When it runs (`rounds.ts`): a second after a change, every 15 s for the others' files, and once more as the app quits, which waits 2 s for it at most. Trouble with the files never stops the app from starting or saving: it is kept as a state, said once and tried again.
- Starting a group and joining one (`groups.ts`). Joining keeps a copy of the whole database first. A database with more than one account can't sync, since a group's files hold one person's data. Starting one first keeps the past as it counts there: days that were due and count for nothing, from before the app kept when a habit was in the archive, are kept as such days, so no other device makes misses of them.
- Restoring a backup in a group. The import is marked in the log as one that replaces everything (`replacesAll`, `Capture.replaced`), so what the backup doesn't have is said to be gone, also what waited outside the tables for a habit the backup brings back. Every device ends as the one that restored it, with its past counted as it did when the backup was made. What another device did that hadn't arrived yet still comes in, by its own clock. With 12,000 days the import takes 2.6 s in a group and 0.6 s elsewhere, on the machine the tests run on.
- Restoring a copy under Settings › Backups in a group. The file itself isn't put back: everything sent since would come in again, and nothing would have changed. Its data is read on the side (`readCopy`: a copy of the file, brought up to date there, in `Booted.readCopy`) and restored like any backup, so every device goes back to it. It works on a server too, where a copy could only be put back by hand. Copies of a newer version, or with more than one person's data, are refused.
- Files that can't be used yet, said where it matters: the log names each once, with what the database said, and Settings › Sync says why some changes wait instead of "Up to date.", on a computer and on a server.

**Scope.** Full `FolderStore` on a plain local folder, `names.ts`, `groups.ts` (Create, Join, Leave, Start over, Remove), the shell's `call`/`reply` (`pickFolder`, and `applySync` with the secrets it writes to `secrets.json` and the refs it drops, read back through `SecretReader`; with the secrets in `secrets.json` (D9) there is no `credential` message unless safeStorage is swapped in later; `revealPath` already arrives in slice 1 with the Backups line, and `saveFile` in 1c with Report a problem and Add to Claude Desktop), the server writing the target to `sync_meta.config` (a lost shell config shows `reconnect`), the Settings › Sync line, the step renderer, and the `SYNC_PROBLEMS` surfaces with the codes marked `3a` there. The first-run flow is `zeroQuestion` (D3); `askDevices` stays available as onboarding data. **Out of scope.** The `aead` codec, key wraps, passphrase and recovery-key screens, `ProviderProfile`, the soak, phones. **Deliverables.** Merged and dark: no user can pick a sync mode yet; tests run it with codec `none` on a local folder.
**Acceptance.**
1. Create, Join, Leave, Start over and Remove pass the proof harness through `FolderStore` on a local folder on three OSes.
2. The contract and `FaultyFs` suites pass on three OSes, and `decade` bootstraps in ≤ 30 s.
3. In an E2E run, each `3a` code reaches its surfaces (Sync line, band, tray tooltip, top notice), and capture stays on in every problem state.
4. axe finds no WCAG 2.2 AA violation in the Sync line or the step renderer, and Join works with the keyboard alone.

**Depends on** 2b; **Effort** 28–34 days (the folder store, snapshot, applied-set and re-home work lands here).
**Proves.** The plumbing is transport-neutral: the folder and the hub plug into the same pieces.
**Stop and rethink if** it passes 48 days.

### Slice 3b · Folder transport
**Goal.** Desktops stay the same through a folder the user already syncs, encrypted end to end.
**Scope.** The `aead` codec, vectors, `group.json` key wraps, the passphrase and recovery-key screens with the shell's `saveFile` call, clipboard hardening for the recovery key (the shell's `copySecret` call, which keeps the key out of clipboard history and clears it after 60 s), folder onboarding (choosing the folder, then choosing or typing the passphrase), `ProviderProfile`, the folder-only codes (`3b` in `SYNC_PROBLEMS`), the soak. **Out of scope.** The tombstone purge, key rotation, Move (slice 4), phones. **Deliverables.** A minor release with folder sync.
**Acceptance.**
1. Created on a Mac and joined on a Windows PC through Dropbox, the PC shows the Mac's data within 2 minutes of Dropbox finishing. Offline edits merge as D6 says.
2. Every provider offered as a quick pick passes the soak checklist; any that fails is hidden.
3. Searching the folder for a known habit name finds nothing. No key or passphrase appears in the DB, WAL, backups, exports or logs.
4. axe finds no WCAG 2.2 AA violation in folder onboarding.
5. Copy on the recovery-key screen goes through `copySecret` with each OS's clipboard format that keeps it out of clipboard history, announces "Copied. ittracks clears it from the clipboard in 1 minute.", and the clipboard no longer holds the key 60 s later.

**Depends on** 3a and 1c; **Effort** 19–25 days (clipboard hardening 1–2). The soak needs two Macs and a Windows PC.
**Proves.** Obsidian-style sync works without syncing a live DB.
**Stop and rethink if** iCloud or OneDrive fails the soak twice after fixes (ship fewer providers), or testers want phones more (revisit the order: H and 4 first; 3a is already done).

### Slice H · HTTPS go-live (parallel, before 4)
**Goal.** Today's Docker server answers over HTTPS inside the user's tailnet, so phones get the PWA and Web Push.
**Scope.**
- The server stays private, reachable only through Tailscale, until slice 4. Tailscale Serve (docs/private-server.md) gives the server its `ts.net` HTTPS address, with `ORIGIN`, `ALLOWED_HOSTS` and VAPID keys. Only devices on the user's tailnet reach it, so phones need the Tailscale app during this stage. No domain is needed yet.
- A reminder's `url` points at `/q/<habitId>?date=<date>&ask=1`, and its actions are capped by `maxActions` per platform (2 for web push), kept as data.

**Out of scope.** Sync and tenants; a public server and its hardening (slice 4). **Deliverables.** A self-hosted server on a phone, and updated docs.
**Acceptance.**
1. On a real iPhone (Home Screen PWA, iOS 16.4+), a reminder arrives with the app closed; tapping it opens that habit's quick-log page, and one tap marks the day done. On a real Android phone, its Done button marks the day done.
2. A log entered offline replays when the PWA is next opened online (iOS has no Background Sync).
3. With `ALLOWED_HOSTS` set, a request with an unlisted Host gets 403.

**Depends on** nothing; **Effort** 2–4 days (private; the public hardening, 1–2 days, ships in slice 4).
**Proves.** Web Push and the phone path work at all.
**Stop and rethink if** iPhone push fails. Then reconsider the native phone app (*Possible later*).

### Slice 4 · Self-hosted hub, with phones through the PWA
**Goal.** A self-hosted server becomes a full sync peer and serves phones.

**Built so far.** Both halves of keeping files on a server, and signing a computer in there. The routes are there and say no (404) unless the config makes the server one others sync through (`syncServer`), which no preset and no environment variable does yet:
- `src/lib/sync/http-store.ts` asks, `src/lib/sync/serve.ts` answers. Every device reads all files of the group and writes only its own; a file is taken when it is whole and what its name says, whichever version wrote it. The address must be https (or this computer), a redirect is never followed, and a refusal carries a word (`revoked`, `too-big`) that the app gives on.
- The list of files carries a tag, and a computer that names the tag it has gets the list only when it is another one. So looking for changes every 15 s costs a few hundred bytes while there are none, however long the group has been going.
- A server's address is a store like a folder is (`StoreConfig`). The key is in `secrets.json` beside the database, never in it, so no backup or export holds one.
- The random histories run over a server too, on a connection that loses, repeats and delays what is asked of it.
- Old files go (`tidy` in `engine.ts`, once a day on the server, `keeps` in its config). Every tap is a file, some 15,000 a year, and each new one would have every computer fetch a list of all of them, 1 MB by then. Now there are those of the last 30 days, one snapshot, and at most 500 more. A computer that was away for longer sends what was done there, keeps a copy of its database, and starts over from the snapshot under a new id, by itself. In the random histories files go after a second, so devices start over all the time.
- The server says with every answer about its files which version it reads, and a computer whose `MIN_READER` is above that says in Settings that the server has to be updated first. No release has raised it yet.
- `src/lib/server/sync/hub.ts` is the server's side in the app. `POST /api/sync/v1/enroll` takes the server's username and password and a name for the computer, starts the group from what the server has if there is none, puts a fresh snapshot there, and answers with a key and the group. After five wrong passwords whoever tries next waits, from a second up to 15 minutes.
- A computer's key (`device_key`) is its own table, not a kind of API key: it opens the sync files and nothing else, and an API key doesn't open those. It writes under the ids it was the first to use, so a database that finds out it is a copy goes on with the same key under its new id, and there is no call for swapping keys.
- `joinServer` (`groups.ts`) is the computer's side: sign in, keep the key, join. When any of it fails nothing has changed and no key is kept.
- `leaveGroup` stops sending and taking, keeps all data and gives the key back. The database goes on recording what changes and when, so signing in at the same group again brings both sides together as if it had only been offline. `forgetGroup` ends that too, and the database can join another group or start one. Signing in again is also how a computer goes on after its key was taken away on the server.
- Settings has a **Sync** group where the config asks for it: on a computer that is offered to sync (`syncVia`), signing in, how it stands and stopping (`member.ts`); on a server others sync through, the computers signed in, each with Remove. Where both have data, signing in says how much each has and changes nothing until someone chooses which goes on; where one of them is empty the other does, without a question. A computer whose data goes on joins like any other and then puts its data back as a change of its own (`own.ts`), so every device gets it the way it gets a restored backup. A copy of what is replaced is kept on that computer. Why it doesn't go on is one word in the engine (`SyncError`) and a sentence in `src/lib/settings/sync.ts`.
- What a server on the internet needs of its sign-in page, on in every server already (`sign-in.ts`, `throttle.ts`): after five wrong passwords in a row for a username the next try waits, from a second up to 15 minutes, and an address that tries many names waits after twenty. Behind a proxy that is one address for everyone unless `ADDRESS_HEADER` says otherwise, hence the twenty. Sign-ins that are over are deleted within a minute. A new password logs out every other device, set in Settings or on the server (`scripts/set-password.mjs --reset`, which logs out all of them). Settings lists the devices signed in, each with Log out, and all but this one can go at once. A device that is logged out gets no reminders until it signs in again.
- The `/q/` fetch-site rule, on every server too: signed in, a quick-log link that a page of another site opened asks before it logs (`cameFromElsewhere`, `guard.ts`). Links with a key, bookmarks, tags and Shortcuts log at once. Over plain http a browser doesn't say who opened a page, so nothing is asked there.

**Scope.**
- `/api/sync/v1/*`, `HttpStore`, device keys, in-app enrolment, rotate and Remove, group creation at the hub, rate limit.
- The hub's own hardening: the `enroll` throttle, the session list with Log out everywhere else, "Also disconnect every computer" on a password change (not built; each computer has its own Remove), and the device list.
- The public-server hardening that needs no hub (H keeps the server private until this slice): `/login` throttled per IP and per login (5 failures, then backoff up to 15 minutes), a password change ends every other session, the sweep deletes expired sessions, and the `/q/` fetch-site rule (D9). Going public stays an additive step (a domain, DNS and Caddy in front of the same server), at this slice or later; it needs a domain then.
- Move, because slice 4 is the first slice with two transports: one group continues from the folder to the hub or back, so no device saves a file. The first device to move copies the roster as `knownPeers`, and the trash sweep's wait set keeps each known peer until it writes status in the new store or is removed. `movedTo` carries only the transport kind, and a native shell dialog names the host the user typed. Moving from `aead` to `none` is confirmed separately. The `moved` code joins `SYNC_PROBLEMS`.
- Refusal codes as data (401 `revoked`, 410 `account_deleted`).
- The retired hub: `POST /api/sync/v1/retire`, the retired notice in its web app, one last push.
- Breaking sync changes as expand, then contract, and a computer that says when its server is too old to read what it sends (D8). The server's reminders go on meanwhile: one for something done on that computer is a mistake that is noticed, and none at all isn't.

**Out of scope.** Tenants, billing, `plan_paused` (5b), pairing codes, relay. **Deliverables.** Docker with `hub.tenancy: 'single'`, and "Your own server" in the desktop app.
**Acceptance.**
1. The `HttpStore` contract suite and the harness (hub as one replica) pass while requests are dropped, delayed and repeated.
2. Path-traversal attempts get only 400 or 403. Every `/api/v1` action refuses device keys, and the 6th failed sign-in at `enroll` has to wait.
3. Existing Docker data becomes the group, and an empty desktop that joins shows it.
4. A Done in the PWA reaches a synced desktop within one pull. A Done queued at 08:00 and replayed at 18:00, after a desktop Skip at 12:00, is refused until Keep mine.
5. A synthetic breaking migration ships as expand, then contract. Desktops on the expand release keep writing the old format until every `devices/*.json`, the hub's included, reports that release. While the hub is behind, the desktop says so ("It runs an older ittracks, so what you do here only shows there once it is updated."), what is done on the hub still gets there, and nothing is lost (`hub.test.ts`).
6. A harness `leave` on the last computer retires the hub. A PWA write afterwards is kept, the retired notice shows, the one last push goes out, and `dueBetween` sends nothing after it.
7. A phone that had reminders from the server still gets them once its group is created and computers have joined, whatever their own Reminders switch says; a Done on a computer that has arrived ends them for that day.
8. The 6th wrong password at `/login` within a minute has to wait, a password change ends every other session, and an expired session is gone after the sweep.
9. FolderSim's mid-stream move to a second store, with one device lagging 31 days, holds P1 and P3, and a desktop moved from its folder to the hub keeps its group without saving a file.

**Depends on** 2b, 3a and H, and 3b for Move; **Effort** 23–39 days: the hub 18–30, the public hardening 1–2, and Move 4–7 (estimate: `knownPeers` and the wait set, the shell dialog and `moved`, the FolderSim scenario). Which devices remind stays with each device, as it is without sync: a computer has its switch, a phone its Web Push subscription on the server. So nothing about it is synced, phones keep their reminders, and a Done stops the others once it arrives.
**Proves.** The hub works as a full peer, and phones work through the web.
**Stop and rethink if** applying changes pushes request p99 on the hub above 250 ms.

### Slice 5a · Cloud closed beta
**Goal.** Up to 50 invited testers on the hosted hub.
**Scope.**
- `TenantPool`, `control.db`, `context()` per request, a fair queue.
- Email sign-up. `Identity` routing for password change, Log out and reset (`changePassword`, `signOut`, `signOutEverywhere`); a reset revokes every session and device key.
- The Web Push endpoint allowlist.
- Encrypted backups: tenants nightly; store files and `control.db` every 5 minutes; each tenant's owning account recorded in the tenant itself. A restore drill.
- The engine's tombstone purge (specified with its harness cases before 5a starts; `purgeDays` is a configured number of days, to be confirmed before work on the hosted hub starts) and the hub's store retention, so deleted data leaves within `deleteDays`.
- Migration `migrationCompat` flags (the server preset opens one additive release ahead; the desktop stays strict), a CI boot of release N−1 on a DB N migrated, and staged deploys on copies of sample tenants.

**Out of scope.** Billing and quotas (5b). Rolling every device back (*Possible later*). Legal, privacy-review, pricing and billing-provider choices for the hosted hub are outside this document. **Deliverables.** Invite-only Cloud.
**Acceptance.**
1. As tenant A, every v1 action and sync key gets 404 for tenant B's data, and B's file hash stays unchanged.
2. Sign-up needs a confirmed email.
3. The drill restores `control.db` first, then a tenant's DB and store. A password sign-in works and a device-key PUT is accepted. A deleted tenant's offsite data is gone after its window.
4. After a password change, the old password gets 401 at `/login` and at `/api/sync/v1/enroll`. After Log out, the old cookie gets 401. After a reset, every device shows `revoked`.
5. A slip with a note is deleted on a desktop. With the clock advanced by `deleteDays` (about 90), the note's text is in no tenant DB, store file or snapshot on the hub, a silent device's files included. `backupDays` later it is in no offsite object. The tombstone purge's harness cases pass.
6. CI boots release N−1 on a DB that N migrated when N's migrations are all additive. Each deploy runs first on copies of sample tenant files in staging.

**Depends on** 4; **Effort** 19–27 days.
**Proves.** One process with one file per tenant is safe.

### Slice 5b · Cloud launch
**Goal.** The hosted hub opens to public sign-up.
**Scope.**
- A billing provider behind `BillingProvider`. Entitlement records and their rules as data.
- 402 `plan_paused` for suspended keys.
- Quotas, the LRU pool, Uptime Kuma, a load test.

**Out of scope.** Passkeys, remote MCP. **Deliverables.** Public sign-up.
**Acceptance.**
1. A sandbox checkout at the billing provider produces a signed webhook and an active entitlement, and replaying the event changes nothing.
2. The hub never rejects valid segments from an active device key over plan limits. Suspended keys get 402 `plan_paused`; re-enrolling a suspended device gets 402 and mints no key; their computers keep their changes and show `plan-paused`. A lapse deletes nothing.
3. Refunding a purchase in the sandbox drops its entitlement. Replaying an adjustment changes nothing.
4. With 2,000 synthetic tenants, request p99 stays ≤ 250 ms during apply bursts.
5. The 5a drill, rerun with tenants that hold entitlements, keeps their entitlements.

**Depends on** 5a; **Effort** 14–22 days.
**Proves.** The same server, with sign-up and billing turned on by config, runs as the hosted hub.

### Possible later

Not planned and not scheduled. Without them, v1 ships the alternative named in each item.

- **Native phone app.** Desktop Local as a phone app: Capacitor, the server in a Worker over sqlite-wasm, `hub` sync, local reminders. **Gate:** demand shown after weeks of PWA use, then a spike (5–10 days) proving OPFS durability and peak memory on real phones. AGPL is checked against App Store terms first. **Effort** 25–40 days, the spike included. v1 ships the PWA through the user's own server (H, 4).
- **Roll every device back** (hosted hub). Needs an exception to the strict desktop downgrade guard. **Effort** 2–4 days. v1 has the operator's disaster-recovery restore.
- **`ittracks://` deep links.** Not estimated. v1 has no URL scheme; keyed http `/q/` links work while the app runs.

### Runtime upkeep

Electron ships a major every 8 weeks, with patch releases in between ([schedule](https://releases.electronjs.org/schedule)). Each major takes about 1 day (bump, full nightly matrix, re-measure `budgets.json`) and each security release adopted about half a day: about 8–12 days a year (an estimate), from slice 1 on. A Renovate or Dependabot group for `electron` turns each bump into a review. Risk 10's promise: an Electron security release ships within 14 days.

## Risks

Ranked by likelihood × impact (L/M/H = 1/2/3, C = 4). The score is in brackets.

| # | Risk | Likelihood | Impact | Mitigation | Early warning signal | Slice |
|---|---|---|---|---|---|---|
| 1 (9) | Unsigned builds add friction: Open Anyway on every Mac install and manual update, SmartScreen and Smart App Control on Windows until SignPath signs | H | H | Download-page steps kept true by the smokes; the SignPath application right after the first unsigned NSIS release | Installs abandoned at the warning | 1–1c |
| 2 (9) | The sync engine overruns or never stabilises | H | H | Capped spike, 2a split out, harness gate, browser-only fallback | Spike past 16 days; nightlies keep failing | 2b |
| 3 (8) | Data loss in a migration, the rekey or a Restore | M | C | Pre-migration backup, alias table, `rekey_merged`, tests on every index, the server-side pre-restore copy | An undocumented change in a fixture export | 1, 2a |
| 4 (8) | A malicious dependency or a hijacked release | M | C | `ignore-scripts`, a minimum release age, pinned actions, immutable releases | A dependency advisory; a failed attestation | 1+ |
| 5 (6) | Providers behave unlike `FolderSim` | H | M | A soak per provider; failures hidden | A soak fails; `evicted` reports | 3b |
| 6 (6) | Schema bumps stall groups on mixed versions, or desktops outrun a self-hosted hub | H | M | `minReader` with column parking (D8); expand, then contract; a server keeps what it can't read yet, and the computer says so | The soak's mixed-version scenario fails | 2b–4 |
| 7 (6) | Packaging unknowns (asar ESM, CDP, AppArmor) | M | H | Slice 0 checks, with fallbacks | The probe fails on a target | 0 |
| 8 (6) | Web Push to phones fails | M | H | H early, on real devices; criteria per platform (no buttons on iPhone) | H's acceptance test fails | H, 4 |
| 9 (6) | Web pages or other OS users drive the local server | M | H | Guard, exact `ORIGIN`, partition-only session | A security suite regression | 1 |
| 10 (6) | Electron upkeep (a major every 8 weeks; fixes within 14 days) | H | M | Upkeep planned from slice 1 (Runtime upkeep), exact pins, an automated pipeline with a Renovate group, smoke tests | More than one major behind | 1+ |
| 11 (6) | Users weaken folder E2EE (weak passphrase, recovery key in the folder) | M | H | Suggested words, 15-character minimum, scrypt 2^17, warnings | Lockout reports | 3b |
| 12 (6) | Deleted data lingers: tombstone cells, silent devices' files, offsite copies, an abandoned hub | M | H | The engine's tombstone purge, the hub's store retention, retired hubs, the `deleteDays` bound | The purge test finds text after `deleteDays` | 4–5a |
| 13 (6) | A bad Cloud deploy can't be rolled back | M | H | `migrationCompat` flags (server preset only), the N−1 boot in CI, staged deploys, idle tenants migrated only a day after a deploy | A staging tenant fails to open | 5a+ |
| 14 (6) | Smart App Control blocks Windows builds; with no Store build, every Windows build is blocked there until SignPath signs it. Even then, SignPath's terms say upstream binaries "must not be signed using your subscription" but may ship inside signed installers ([terms](https://signpath.org/terms)), so Electron's DLLs and the prebuilt better-sqlite3 and argon2 `.node` files ship unsigned: `check-package.mjs` lists those exact files as allowed unsigned (every other PE file must be Valid). Whether Electron's main executable, renamed, counts as the project's own build is UNVERIFIED and asked in the application, and Smart App Control, which also blocks unsigned DLLs and native modules inside a signed app, may still block ittracks with a signed installer (UNVERIFIED). SignPath also reserves the right to require only signed files in signed packages later | H | M | Testers with it off; the project's own files signed once SignPath approves; a VM check in 1c records whether Smart App Control runs the app; the download page says so | "Blocked part of this app" reports | 1, 1c |
| 15 (6) | The Mac app updates by swapping its own bundle, which no Apple framework backs, and macOS registers the ad-hoc signed app with notifications off, so a Mac user who skips the Allow step gets no reminders and no error (the `show` event fires anyway) | H | M | A first notification when reminders are switched on, so macOS asks for Allow before the first reminder; the download page says so; revisit Apple signing if Mac users ask for auto-update | Mac testers report missing reminders or ask for auto-update | 1–4 |
| 16 (6) | SignPath Foundation declines or approval lags: its terms require an OSI licence with no commercial dual-licensing, named Author, Reviewer and Approver roles (whether one person may hold all three is UNVERIFIED and asked in the application), and manual approval of every release ([terms](https://signpath.org/terms)) | M | H | Apply right after the first unsigned NSIS release; the hosted hub runs the same AGPL code, so it fits the terms; no paid fallback certificate, so Windows stays unsigned and the download page says so | No answer within weeks | 1c+ |
| 17 (4) | Concurrent edits keep only one side (`$entries`, +1s) | M | M | Field-patch saves, op ids, `tally` later | Reports of lost counts | 2b–4 |
| 18 (4) | Size (120–160 MB download, 364 MB of memory) puts users off | M | M | Budgets in CI; the Tauri path stays open | Testers complain | 0–1 |
| 19 (4) | One process stalls other tenants during bursts | M | M | Fair queue, load test, worker threads | p99 above 250 ms | 5b |
| 20 (4) | Tenants leak into each other through the ambient `db` seam | L | C | File per tenant, throw outside a context, two-tenant tests | An isolation test fails | 5a |
| 21 (4) | A lost `control.db` loses accounts, the key mapping and plan entitlements | L | C | 5-minute offsite copies, each tenant's owning account recorded in the tenant, a drill that restores it first | The drill fails | 5a |

## Terms

Terms and code names used on this page, in alphabetical order.

- **AAD (associated data):** bytes an AEAD cipher authenticates without encrypting; here the plaintext envelope, so a file cannot be relabelled.
- **ABI, electron-rebuild:** a native module's binary interface to the Node or Electron version that loads it, and the tool that recompiles native modules for Electron's ABI. A module built on Node-API needs no per-ABI rebuild.
- **adapter-node:** SvelteKit's adapter that builds the app as a Node server (`handler.js`). Run on its own, it takes over the process signals, so the desktop wrapper imports its handler instead.
- **Add to Claude Desktop:** the Settings › AI assistants action (slice 1c) that saves the attested `ittracks.mcpb` bundle where the user picks and shows it in the file manager, so the user can open it with Claude Desktop, an AI assistant app that acts as an MCP client.
- **Add-up counter:** a numeric field logged in steps (for example +1 taps) whose day value is the sum of the steps. In v1 it is an ordinary register, so two concurrent +1s on different devices keep one.
- **Ad-hoc signed:** a Mac app signed without an Apple certificate (`identity: "-"`) and never notarized. Gatekeeper blocks it until the user clicks Open Anyway, and Squirrel.Mac won't update it (the app swaps its own bundle instead). It can show notifications once the user turns on Allow notifications (slice 0).
- **AEAD, AES-256-GCM:** authenticated encryption, which also detects any change to the sealed bytes. AES-256-GCM through WebCrypto seals every folder file.
- **AGPL:** the GNU Affero General Public License 3.0, ittracks's open-source licence.
- **`ALLOWED_HOSTS`:** the server setting that lists the Host names it answers (`allowedHosts` in `ServerConfig`). While it is unset, a Docker server accepts any Host; once it is set, unlisted Hosts are refused.
- **ALS (AsyncLocalStorage):** Node's storage that follows one request or job through its asynchronous calls. The `db` seam uses it to find the current tenant's database.
- **`api_token.kind = 'device'`:** see Device key.
- **AppArmor:** a Linux security module. On Ubuntu 24.04 its user-namespace restriction can stop Chromium's sandbox, which slice 0 probes.
- **Applied set (`sync_applied`):** the files a replica has applied, by device, seq and hash; a missing file delays only itself.
- **Area:** a life area (Fitness, Learning…) that groups habits and Tasks. Starter Areas are the ones ittracks creates for a new account.
- **argon2:** the native password-hashing module the server uses; like better-sqlite3, it ships as prebuilt `.node` files.
- **asar:** Electron's archive for app code; native `.node` files are unpacked from it. Asar integrity, one of the fuses, makes Electron check the archive's hash at start.
- **Attestation:** a signed record of how, and from which commit, CI built a release file; `gh attestation verify` checks it.
- **AUMID (AppUserModelID):** the Windows id of an app. It must equal the appId, on the app and on its Start Menu shortcut, for notifications to work.
- **axe:** an automated accessibility checker; the tests run it with the WCAG 2.2 AA rules.
- **Background Sync:** a browser API that sends queued requests while a web app is closed. iOS lacks it, so an offline log replays when the PWA is next opened.
- **`backupDays`:** on the hosted hub, how many days offsite backups are kept.
- **`backupsDir`:** the folder where automatic backups and pre-restore copies go (a `ServerConfig` key).
- **`basic_text`, `weak-keyring`, `key-lost`, `credential`:** what only the later safeStorage swap-in would bring: on Linux, Electron's `basic_text` backend stores secrets without a real keyring (shown as the `weak-keyring` warning); `key-lost` is shown when the keyring loses the key; and the `credential` message is how the shell would push a secret to the server.
- **better-sqlite3:** the synchronous SQLite driver for Node that the server uses, with prebuilt native modules.
- **`BillingProvider`:** the interface behind which the hosted hub's billing provider sits; the provider's signed webhooks become entitlement records.
- **Black box, parameterized, scale-invariant:** properties the design aims for: a unit with defined inputs and outputs, behaviour set by data, and the same unit working alone or nested (one engine, alone or behind any store).
- **`BlobStore`:** the only per-mode sync adapter (`MemoryStore` for tests, `FolderStore`, `HttpStore`): list, get, put and remove of whole files, one writer per key.
- **`budgets.json`:** the CI performance budgets (installer size, cold start, memory, quit time and others), recalibrated after slice 0 and re-measured on every Electron major.
- **`bulk_batch`, `undo_snapshot`:** local tables that hold Undo data for bulk edits and for single edits. They never sync, and the rekey clears them.
- **Caddy:** a web server that obtains HTTPS certificates itself; one way to put a public domain in front of an ittracks server.
- **Capacitor:** a framework that wraps a web app as a native phone app. The possible later native phone app would use it, with the server in a Web Worker over sqlite-wasm.
- **Capture:** generated SQLite triggers that record every synced change into `sync_log`.
- **CDP (Chrome DevTools Protocol):** Chromium's remote-debugging interface; slice 0 checks how fused builds handle it.
- **Changesets:** records of changed rows from SQLite's session extension. better-sqlite3 does not compile the extension in, and changesets carry no HLC.
- **`check-package.mjs`:** the release script that checks a packaged build before it is published (its build channel, its Electron version, that no URL scheme is registered) and, on a signed Windows build, that every PE file is signed except the upstream files on its allowed-unsigned list (Electron's DLLs and the prebuilt better-sqlite3 and argon2 `.node` files).
- **CI:** continuous integration: the automated build and test jobs that run on every pull request (PR), nightly and for releases.
- **Cloud:** the hosted hub: ittracks run as a hub for many users, with one SQLite file and one store per tenant, and sign-up and billing turned on by config (slices 5a and 5b).
- **Codec:** the sealing step, `none` (hub over TLS) or `aead` (folder).
- **Column group (`TableSpec.groups`):** columns that are written and read together, such as a habit's schedule, earlier schedules and start date. A change to any member logs the whole group as one cell, so per-column LWW never merges two edits into a history neither device wrote; of two concurrent edits to one group, one wins whole. Changing a group's members is a breaking migration.
- **Column parking:** keeping cells of columns or tables this version lacks in `sync_parked` and replaying them after an update.
- **Compaction:** writing a snapshot, then deleting the segments it covers once the other devices have had time to fetch them (`tidy`).
- **Compensating-write undo:** an undo that writes the inverse change as a new synced edit; deferred.
- **Conflict copy:** a duplicate file a sync tool creates on a clash; never treated as data.
- **Connect again:** see Leave.
- **`context()` (`db` seam):** the one place app code gets its database from. `context()` resolves `db` per request or job through AsyncLocalStorage, so one process can serve many tenant files.
- **Contract suite:** one test suite that every `BlobStore` adapter must pass: `MemoryStore`, `FolderStore` on a real folder and over `FaultyFs`, every `FolderSim` view, and later `HttpStore` against an in-process hub.
- **`control.db`:** the hosted hub's shared database: users, sessions, tenants, the device-key index, entitlements and billing events.
- **`copySecret`:** the shell call (slice 3b) that copies the recovery key in a clipboard format each OS keeps out of clipboard history, and clears it after 60 s.
- **Craving:** see Slip.
- **CRDT:** conflict-free replicated data type; the registers here are simple state-based CRDTs. A document CRDT, a rejected alternative, keeps a whole document as one such structure.
- **Create, Join:** group operations. Create starts a sync group and publishes a baseline snapshot of this device's data; Join takes a kept copy of the local database, then adopts the group's snapshot.
- **Crockford Base32:** an alphabet without ambiguous letters, used for the recovery key.
- **CSP (Content Security Policy):** a response header that limits what a page may load and run.
- **CSRF (cross-site request forgery):** a page on another site making the browser send a request, with the user's cookie, to the server. SvelteKit's origin check refuses cross-site form posts.
- **D (harness property):** given the same instant (never the same time zone), every replica's recomputed derived rows are equal at quiescence. Each replica recomputes with one injected instant and its own settings, so a device-local time zone shows up as a failure instead of being hidden.
- **D-Bus:** the Linux desktop message bus; desktop notifications go through its `org.freedesktop.Notifications` service, which slice 0's test replaces with a stub.
- **Dark:** merged and released but switched off, so no user can turn it on yet (slices 2b and 3a).
- **`dataDir`:** the data location the user chose, if any; otherwise the per-OS default.
- **deb, dmg, AppImage:** a Debian/Ubuntu package, a macOS disk image, and a self-contained Linux app file.
- **`decade`:** the heavy synthetic test fixture: ten years of data (30 active and 60 archived habits with their Tasks and Metrics, slips and notes) on three devices, used for time budgets.
- **`_del`, `_ins`, `_back`, `_final`:** the existence registers of a synced row. `_del` records a delete (the row's tombstone); on delete-wins tables a delete also competes with `_ins`, an explicit insert or re-insert, and `_back`, an Undo. `_final` records that a device let the row go because its time in the trash was up.
- **`delete_after`:** a trashed row's deadline register. Clearing it (an untrash) or moving it past a `_final` brings the row back everywhere.
- **`deleteDays`:** the bound within which deleted data leaves the hosted hub (about 90 days).
- **Delete-wins:** an existence rule: a delete beats concurrent edits and inserts, and only an explicit re-insert with a higher HLC revives the row.
- **Dependabot:** see Renovate.
- **Derived rows:** rows the app recomputes (due and missed days, group rows, rollups, routine status, default picks, add-up totals); never synced. `DERIVED_WRITERS` lists the code that writes them, which runs uncaptured.
- **Deriver (`derive` module):** recomputes the derived rows of each affected habit from its earliest changed date after each apply.
- **Desktop Local:** slice 1's product: the desktop app in Local mode, with no sync.
- **Device key:** a revocable hub credential (an `api_token` row whose new `kind` column is `'device'`) bound to one device id and minted only by in-app password enrolment (`enroll`). The hub uses it to enforce single-writer prefixes, and every `/api/v1` action refuses it.
- **`DeviceStatus`:** the sealed status file each device writes as `devices/<device>.json`: last seq, schema, app version, what it has seen, stuck files and `snapshotsListed`, among others.
- **Discovery file:** a 0600 file (`~/.ittracks/desktop.json`) that the desktop app writes after boot and deletes on quit; the MCP script finds the server's port through it. It never holds a key.
- **DNS rebinding:** an attack in which a web page's domain is re-pointed to 127.0.0.1, so the browser talks to a local server; a Host allowlist stops it.
- **Drizzle:** the TypeScript ORM and migration tool the server uses; it records migrations in a journal.
- **`dueBetween`:** the pure function that says which reminders are due between two instants; every sender uses it.
- **E2E test:** an end-to-end test that drives the built app (its window or the browser) as a user would.
- **E2EE:** end-to-end encryption; only the user's devices hold the key.
- **Electron:** the framework that builds desktop apps from Chromium and Node.js.
- **electron-builder, electron-updater:** the tools that package the Electron app into installers, and that update it from GitHub Releases.
- **`enroll`:** the hub endpoint (`/api/sync/v1/enroll`) where a device signs in with the account password to get its device key; it is throttled.
- **Entitlement:** a hosted-hub record of what an account may use, kept as data and driven by billing-provider events.
- **`$entries`:** the one register that holds all of an occurrence's entries, as canonical JSON without ids. A save replaces the whole day, so of two concurrent saves of one day, one wins.
- **Entry, set, `path`:** an entry is one row of logged values, such as one set of an exercise; `path` is the entry's place in the habit's slots, and all sets of one Task share it.
- **Envelope:** the plaintext header line of every sync file (format, kind, codec, group, device, seq, part, hash).
- **ESM:** ECMAScript modules (`import` and `export`); slice 0 checks that Electron loads them from the asar.
- **Event:** a row of the append-only `event` log of what happened (a habit done, a value logged, a slip) and through which source. Events sync grow-only, with a new `uid` and an HLC; their `seq` stays local, and `markedVia` (the read that finds which routine day's Done or Skip marked a day) orders them by HLC.
- **Expand-then-contract:** a breaking format ships as a release that reads both formats (expand), then one that writes the new one (contract).
- **fast-check:** a property-based testing library: it generates random operation sequences and shrinks a failing one to a small case. The proof harness runs on it, in Vitest.
- **`FaultyFs`:** a fault-injecting file system that replaces `node:fs/promises` inside `FolderStore` in tests: busy or denied renames, full disks, a crash between write and rename, leftover temp files, files that vanish between listing and reading, and placeholders that throw on read.
- **Field-patch saves:** form saves that send (field, was, set) triples, as the PATCH endpoints already do, so a stale form changes only the fields the user edited (slice 2b).
- **`fillMisses`, `createOccurrence`:** the server functions that write a missed day for each due day nobody logged, and that create an occurrence row; D5 makes both use the deterministic id.
- **FK, PK:** foreign key and primary key.
- **Flathub:** the main app store for Linux Flatpak packages; out of scope for 1.0.
- **`FolderSim`:** the harness's hostile fake folder: it delays, reorders, duplicates, truncates, evicts, conflict-copies, rolls back and clones files, skews clocks and mixes schemas.
- **Forget row (`sync_device`):** the synced record behind Remove; peers stop waiting for that device, which keeps syncing.
- **Forget them:** see Leave.
- **Fork:** a device taking a new id after its database was copied or restored, so two branches never share one id.
- **Fractional index:** a list position stored as a value between its neighbours, so an insert never renumbers the list; deferred.
- **`freezeWith`:** the plan an occurrence's user fact was made against (`variant_id`, `picks`, `extra`, `goals`), stored as LWW registers, so a pick that a user fact acts on never changes.
- **Frontier, tombstone GC, `retireDays`, rebase:** machinery for dropping tombstones for good, none of it in v1: a frontier is the point every device is known to have passed; tombstone GC deletes the tombstones behind it; `retireDays` would retire a device silent for that long; a rebase rewrites history onto a new base.
- **Fuses:** Electron build switches fixed in the binary: RunAsNode (`ELECTRON_RUN_AS_NODE`), NODE_OPTIONS, the inspect flags, asar integrity and cookie encryption.
- **Gatekeeper:** macOS's check that blocks apps that are not notarized, at the first launch of a downloaded app.
- **GDPR special-category data (Art. 9):** personal data that the EU's General Data Protection Regulation protects more strictly, such as health data; slips and cravings probably count (UNVERIFIED).
- **`graceMs`:** how long (30 days) a segment stays in the store after it came in, also once a snapshot covers it.
- **Group (sync group):** the set of devices sharing one sync directory and key. Not a habit group, which is a habit whose days come from the habits inside it.
- **`group.json`:** the group's write-once file: KDF parameters, the data key wrapped by the passphrase and by the recovery key, `check` (which verifies an unwrapped key) and `replaces` (the group this one starts over from).
- **`groups.ts`:** the module with the group operations (Create, Join, Leave, Start over, Remove); only the app's own cookie session can run them.
- **Grow-only:** rows that are only ever inserted, never changed or deleted (events).
- **Guard:** the server check of Host, Origin and Sec-Fetch-Site that keeps web pages and rebinding attacks out.
- **H (slice):** the HTTPS go-live slice: today's Docker server answers over HTTPS inside the user's tailnet, so phones get the PWA and Web Push. It runs in parallel and finishes before slice 4.
- **HLC (hybrid logical clock):** wall-clock milliseconds plus a counter plus the device id; orders edits even when clocks drift.
- **Host sender (`notify: 'host'`):** the desktop's reminder sender: the shell shows OS notifications itself, with no HTTPS or Web Push. The other value, `webpush`, sends Web Push from a server.
- **`HttpStore`:** the `BlobStore` adapter that talks to a hub over `/api/sync/v1/*`.
- **Hub:** an ittracks server acting as a full sync peer; Cloud is a hub with tenants and billing.
- **`hub.role: 'relay'`:** a possible later hub role that only stores encrypted files, with nothing for phones, the web or AI.
- **`hub.tenancy`:** `'single'` for a self-hosted hub (one account), or `'per-file'` for the hosted hub (one SQLite file per tenant).
- **`Identity` routing:** account actions (password change, log out, reset) go through the `Identity` interface, which uses today's tables on a self-hosted server and acts on `control.db` on the hosted hub.
- **`idleMs`:** how long (10 s) a segment stays open without new changes before it closes.
- **`ignore-scripts`:** an npm setting that runs no package install scripts; with a minimum release age (npm refuses package versions younger than a set number of days) and pinned actions (GitHub Actions referenced by full commit hash), it guards the build against a malicious dependency.
- **Immutable releases:** GitHub releases whose files and tag cannot change once published.
- **Journal, journal index:** Drizzle's ordered list of migrations, and a migration's position in it (`0000` to `0023` at commit cb3b309; `0024` is the next). A sync file's `schema` is its writer's journal index.
- **KDF:** key-derivation function: it turns a passphrase or another key into an encryption key. Its parameters are stored as data in `group.json`.
- **Keep mine:** the button that resends an offline action the hub refused as stale, counting it as made now; the other choice is Use the other one.
- **Kept copy (`keepBackup`):** a verified backup taken before any risky step (migration, Join, restore).
- **Kernel:** the merge-and-apply step of the engine.
- **Kit, Kit 3:** SvelteKit, the web framework ittracks is built on, and its next major version (slice 1b). Kit 3 renames `invalidateAll()`, which reloads every page's data, to `refreshAll`.
- **`knownPeers`:** Move's roster of devices, copied by the first device to move; the trash sweep keeps waiting for each until it writes status in the new store or is removed.
- **Lamport clock:** a counter-only logical clock; under it a busy device always wins.
- **`lastDone`:** when each Task was last done on this replica. fill.ts's `pickTask` ranks candidates by it, after preferred Tags and before the tie-break, so unfrozen picks agree only at quiescence.
- **`lastGood`:** the app version and schema of the last start that reached `ready`, kept in the shell config; after a failed update the app offers that version.
- **`last.json`:** the file in `pre-update/` that names the newest pre-migration snapshot; pruning keeps the three newest snapshots and never the one it names.
- **`latest*.yml`:** the update metadata files (`latest.yml`, `latest-mac.yml`, `latest-linux.yml`) that electron-updater reads from a release.
- **Leave, Connect again, Forget them:** stop syncing but keep recording changes (`sync_meta.left`); re-home the kept changes into the group; drop them and return to plain Local mode.
- **Local auth (`auth: local`):** the desktop server's sign-in. It seeds a session at boot from the hash of a token the shell keeps in memory, and the shell sets the cookie; there is no login screen. `LOCAL_SESSION_MS` is the session's lifetime (10 years).
- **Local mode:** sync mode `local`: no sync; the engine is idle and capture is off.
- **Loopback:** the 127.0.0.1 address, reachable only from the same computer.
- **LRU pool:** from slice 5b, the hosted hub's `TenantPool` (slice 5a) opens tenant files lazily and keeps the most recently used ones open.
- **LWW register, LWW-element set:** a register holds a value, its HLC and its device, and the higher clock wins (last writer wins). An LWW-element set is a set whose members each have their own `_del` register.
- **`markedVia`:** see Event.
- **`maxActions`:** how many buttons a notification can show on a platform (2 for web push); reminders cut their actions to it, kept as data.
- **`maxFutureMs`:** how far ahead (5 min) a change's clock may be before the change is held rather than adopted.
- **MCP:** Model Context Protocol, how AI assistants query ittracks.
- **MCPB (`ittracks.mcpb`):** an MCP bundle file that an MCP client such as Claude Desktop installs in one step ([MCPB](https://github.com/modelcontextprotocol/mcpb)); see Add to Claude Desktop.
- **MessagePort:** the message channel between Electron's main process and the utility process; it carries the wrapper protocol.
- **Metric:** a value a Task logs: number, count, duration, checkbox, choice or text. An option id names one option of a choice Metric.
- **`migrationCompat` flag:** marks a migration `additive` or `breaking`, so a server can roll back over additive ones.
- **`minReader`, `MIN_READER`:** the oldest schema allowed to read a file; raised only by breaking migrations.
- **Move:** one sync group continuing from one store to another (folder to hub or back) without saving a file (slice 4).
- **`movedTo`:** the field that tells a group's devices which transport kind the group moved to; the `moved` problem code shows it.
- **N−1 boot:** a CI check that release N−1 still opens a database that release N migrated, when N's migrations are all additive.
- **Named scenarios:** fixed harness schedules for cases that random runs rarely hit, such as a removed device that keeps publishing, a device offline for months with edits to rows deleted meanwhile, a file-copy restore and a stale editor.
- **`names.ts`:** the one grammar for sync file and folder names; a name it cannot parse (such as a conflict copy) is never data.
- **Natural key:** a key made of data that never changes, such as an occurrence's habit and date; only such keys become UUIDv5 ids.
- **NDJSON:** newline-delimited JSON, one record per line.
- **`@noble/hashes`:** a JavaScript library of hash functions and KDFs (scrypt here) that runs in Node and in browsers.
- **Node-API:** Node's stable interface for native modules; a module built for a Node-API version loads in any Node or Electron that supports it, without a rebuild.
- **`node:sqlite`:** Node's built-in SQLite module, experimental on Node 24.
- **Notarization:** Apple's malware scan that lets a signed Mac app open without warnings; the Mac builds skip it.
- **`notify`:** two meanings: the server's reminder sender (`ServerConfig.notify`, see Host sender), and the updater kind that only says an update exists and links the download (the macOS and deb builds).
- **`notifyAction`:** a fallback message the shell would send over the MessagePort to run a reminder button's action as the app, added only if slice 0 shows that the shell's HTTP call loses its `Origin` header.
- **NSIS:** the Windows installer format; the only Windows build.
- **`NsisUpdater`:** electron-updater's updater for NSIS installs; it accepts a downloaded installer only if it is signed by the pinned publisher name.
- **Obsidian-style sync:** syncing an app's data through any file-sync folder, as the notes app Obsidian does with its vaults.
- **Occurrence:** one habit on one date: due, done, skipped or missed.
- **`occurrence_alias`:** the table that maps an occurrence's old id to its new one after the rekey, so queued outbox URLs and notification buttons still resolve.
- **`offlineCache`:** the `ServerConfig` switch for the web app's offline cache: off on the desktop, on for a server.
- **`offsetMs`:** a group clock offset that a device whose wall clock is behind adopts only when two or more peers agree.
- **Op id:** an id the client mints at tap time and sends as an idempotency key, so a +1 replayed after being offline counts once.
- **Open Anyway:** the button under System Settings › Privacy & Security that lets a Mac app that Gatekeeper blocked open. Since macOS Sequoia it is the only way, and it is needed at the first launch and after each manual update.
- **OPFS (Origin Private File System):** a browser file system private to one site; the possible later phone app would keep its database there.
- **Option id:** see Metric.
- **`ORIGIN`:** the server's public origin (scheme, host and port). SvelteKit's CSRF check compares requests with it, so on the desktop it equals the window URL exactly.
- **OSI licence:** a licence approved by the Open Source Initiative; SignPath Foundation signs only projects under one.
- **Outbox:** queued writes: the browser's offline outbox, and `sync_outbox` for sealed files not yet put.
- **P1:** equal register projections at quiescence: every replica ends with the same winning value for every register of every synced table.
- **P2:** a snapshot plus its tail equals a full replay.
- **P3:** no acknowledged fact is lost, except to a later write of the same register or to a revival stamped below a purge marker that reaches it later; a deleted row never returns without a later explicit re-insert or Undo; a row let go from the trash returns only if someone took it out of the trash, or put it back with an Undo or a backup (then its time is still up, and the next sweep takes it).
- **P4:** no apply aborts; at quiescence `sync_shadow` holds only deleted rows' cells, children held under deleted parents, and links and sets that point at deleted rows.
- **P5:** HLCs stay monotonic across crashes; garbage collection never changes a projection; a purge never changes a live or derived row on the purging replica, and elsewhere changes only rows that a write stamped below its marker revived and dependent rows the purging replica never saw.
- **P6:** idempotence: re-delivering a segment or pulling again changes nothing.
- **P7:** `foreign_key_check` is empty, `integrity_check` is ok, and unique indexes hold.
- **P8:** no duplicate natural keys: one occurrence per (habit_id, date); each UUIDv5 id equals the UUIDv5 of its key in the one constant namespace; no duplicate starter Areas or option ids.
- **P9:** stable default picks: a pick that a user fact froze (`freezeWith`) never changes on any replica; unfrozen picks are equal on every replica at quiescence, given one instant.
- **p99:** the 99th-percentile request time: 99 % of requests take less.
- **Pairing codes:** a short-lived code that a connected device shows and a new device exchanges for its device key, without the password; not in v1.
- **Partition (persistent):** an Electron storage area for cookies and site data that survives restarts. The desktop session cookie lives only there, so browser tabs never hold it.
- **Passkeys:** sign-in with a key held by the user's device instead of a password; possibly later for the hosted hub.
- **PE file:** a Windows Portable Executable: an `.exe`, `.dll` or `.node` binary.
- **Pick (default pick):** the Task an auto-filled slot chooses for a day. Unfrozen picks are derived, with a `{habitId, date}` seed for fill.ts's tie-break; a user fact freezes the pick it acts on (`freezeWith`).
- **`pickTask`:** fill.ts's function that chooses the Task for an auto-filled slot.
- **`plan_paused`:** the 402 answer the hosted hub gives a suspended device key; the computer keeps its changes and shows the `plan-paused` problem code.
- **Preset:** a named bundle of `ServerConfig` values (`desktop`, `server`).
- **`pre-update/`:** the folder of `sqlite.backup` snapshots taken before each migration; see `last.json`.
- **Proof harness:** fast-check tests that run many replicas over `FolderSim`; the gate before sync ships.
- **`ProviderProfile`:** one data row per file-sync provider (iCloud Drive, Dropbox, OneDrive, Google Drive, Nextcloud, Syncthing, other): how to detect its folder, its default ignore patterns, and hints such as how to keep files downloaded. There are no provider code paths.
- **PSS (proportional set size):** a process's memory, with shared pages split among the processes that share them; the memory budget uses it.
- **`purgeDays`:** the age after which a hub's tombstone purge drops a tombstone's cell values: a configured number of days, to be confirmed before work on the hosted hub starts.
- **PWA:** the installable web app; how phones use a hub.
- **`/q/` link:** a quick-log link, `/q/<habit id or name>`, that logs a habit as soon as it is opened when it carries a key or an option such as `value` or `go=1` (from a Shortcut, a bookmark, an NFC tag, a QR code or, from slice H, a reminder); signed in with neither, it opens the habit's quick log. Signed in, it works with the session cookie; a keyed link carries an API key. Under the `/q/` fetch-site rule, a cookie-authenticated `/q/` GET that would log needs `Sec-Fetch-Site` same-origin or none, otherwise it shows a confirm page.
- **Quarantine:** the attribute macOS adds to a downloaded file, which makes Gatekeeper check the app at its first launch.
- **Quick pick:** a provider folder that folder setup offers as a one-click choice, shown only when that folder exists and the provider passed the soak.
- **Quiescence:** the harness's settled state: faults healed, time advanced past the largest clock skew plus `maxFutureMs`, every replica upgraded, and pulls repeated until nothing changes.
- **`QUIT`, Quit budget:** the shell's quit timing record (windows get 2 s, then the server 8 s, and the server is killed at 10 s; 12 s at worst), and the 3 s target for a graceful quit in `budgets.json`.
- **Reachability:** how the client decides whether it is online; the desktop injects it instead of using `navigator.onLine`.
- **Recovery key:** `ITK1-` plus 7 groups of 4 Crockford Base32 characters; it opens the folder if the passphrase is lost.
- **Register:** a synced cell: a value, its HLC and the device that wrote it.
- **Re-home:** moving a replica into a group that replaces its own, carrying its data as a snapshot.
- **Rekey (`rekey.ts`, `rekey_merged`):** the one-time migration in slice 2a that gives occurrences their deterministic ids and merges duplicate days, keeping every fact; dropped rows go to `rekey_merged`.
- **Remote MCP:** MCP served by a hub over the network to AI assistants elsewhere, rather than through the local script; out of scope for slice 5b.
- **Remove:** see Forget row.
- **Renovate, Dependabot:** bots that open pull requests for dependency updates.
- **Replace batch (`Capture.replaced`):** a restore or import while synced, logged as one batch that every device applies.
- **Replica:** one device's, or the hub's, copy of the data, which the sync engine keeps in step with the others.
- **Report a problem:** the slice 1c feature that offers a report zip (versions, OS, the two newest redacted logs) after a crash; crash dumps go only through GitHub private vulnerability reporting.
- **Retired hub:** a server whose last computer left; its web app says it no longer syncs.
- **`revealPath`:** the shell call that shows a file in the OS file manager.
- **Runner:** a GitHub Actions machine image that CI builds or smoke-tests on, such as `macos-26`, `macos-26-intel`, `windows-2025` and `ubuntu-24.04`.
- **safeStorage:** Electron's API that encrypts secrets with the OS keychain or keyring; a later swap-in behind `SecretReader`.
- **`saveFile`, `pickFolder`, `applySync`:** shell calls the server makes over `call` and `reply`: the native Save dialog, the native folder picker, and applying a confirmed sync setup, which writes its secrets to `secrets.json`.
- **scrypt:** the slow, memory-hard KDF that turns the passphrase into a key (N = 2^17).
- **`Sec-Fetch-Site`:** a request header browsers send that says where a request comes from: same-origin, same-site, cross-site, or none (typed or bookmarked).
- **`secrets.json`, `SecretReader`, `fileSecrets`:** the 0600 file beside the database that holds sync secrets (a folder key or a hub token) by ref, the interface through which the server reads them, and its file implementation.
- **`seed-demo.mjs`:** the repository's script that fills a database with demo data.
- **`SEED_WRITERS`:** the list of code that seeds data (starter Areas, starter boards, seeded measures). It stays captured, but while sync is on it runs only on a complete replica.
- **Segment:** one immutable, sealed file of changes from one device (`changes/<device>/<seq>-<hash8>.seg`, where `hash8` is the start of the file's hash). Its sealed `SegmentMeta` line holds the count, schema, `minReader`, app version and HLC range.
- **`seq`:** a per-device, gap-free sequence number of the files a device publishes. The `event` table's `seq` is a separate, local counter.
- **`SHIPPED`, "Sync v1" box:** the list of what slice 3b ships, and the harness profile sized to it (core operations, clock skew, evicted files, conflict copies, crashes, restores, clones, time zones, additive migrations and hostile input). Features built but not shipped run only nightly.
- **SignPath Foundation:** a free code-signing service for open-source projects; once it approves, it signs the Windows installer with "SignPath Foundation" as the publisher.
- **Slice, spike:** a slice is a shippable step of the roadmap; a spike is a time-boxed experiment.
- **Slip, craving:** a slip is a logged lapse of a break habit; a craving is a logged urge of a break habit that the user resisted. Both sync as delete-wins rows.
- **Smart App Control:** a Windows 11 feature that blocks unsigned apps, and unsigned DLLs and native modules inside signed ones, with no per-app override; it can be off or in evaluation mode.
- **SmartScreen:** Windows' check on unrecognized apps; it warns before an unsigned installer runs (More info › Run anyway, [UW–Madison KB](https://kb.wisc.edu/hd-cps/144696)).
- **Snapshot:** all one device shares, as a database in sealed parts, with the list of segments it holds; a new device starts from it.
- **`snapshotsListed`:** the snapshots a device's status says it has seen; a device deletes its own covered segments only once another device lists the snapshot.
- **Soak, soak checklist:** a manual test on two physical machines per provider, run before slice 3b ships and before any release that changes `SyncLog`, `FolderStore` or the file format. A provider that fails is not offered as a quick pick.
- **`spctl`:** the macOS command-line tool that asks Gatekeeper whether it would allow an app.
- **SQLCipher:** an encrypted build of SQLite; rejected because it is another native build.
- **sqlite-wasm:** SQLite compiled to WebAssembly, so it runs in a browser or in a phone's web view.
- **Squirrel.Mac:** the macOS update framework under electron-updater; it installs updates only into a signed app.
- **Stale-replay guard:** the server refuses a queued offline action as stale when what it would write was said or changed after the action's tap time; the user then picks Keep mine or Use the other one.
- **Stamper:** assigns HLCs to captured changes.
- **Start over:** a new group from this device's data; how to change the passphrase or lock a device out.
- **stdio snippet:** the configuration in Settings › AI assistants that runs ittracks's MCP script with the system Node over standard input and output.
- **Step renderer:** the component (slice 3a) that renders onboarding flows from `Step` data, for first run and Settings › Add a device.
- **Store retention:** on a hub, deleting a long-silent device's files that a listed hub snapshot covers, so deleted data does not linger in the store.
- **`_summary`:** a flag on an entry that holds a Task's day values logged one field at a time (for example through MCP or a quick-log link) rather than one set. It holds single values, not only add-up totals, so it cannot be recomputed.
- **`sveltekit:shutdown`:** the event adapter-node emits on SIGTERM and the wrapper emits on `quit`; its handler stops the timers, checkpoints the WAL and closes SQLite.
- **Sync line, band, top notice:** where sync state shows: the Sync line in Settings, the status band in the app's layout, the tray tooltip, and a notice at the top of the page with the actions as buttons.
- **Sync mode:** `local`, `folder` or `hub`.
- **Sync problem codes (`SYNC_PROBLEMS`):** the one table of sync problems and their copy; each code is marked with the slice that brings it (`3a`, `3b`, 4 or 5b), and no problem discards a change. Codes this page names: `reconnect` (the shell config or the secret is lost while a target is set), `evicted` (files are only in the cloud, not on this computer), `revoked` (the hub no longer accepts this computer), `moved` (the group moved to another store), and `plan-paused` (a hosted-hub plan paused sync on this computer).
- **`sync_ctl`:** the one-row table whose flag `capture` says whether the triggers write to `sync_log`.
- **`sync_shadow`:** the engine's table of values that can't be in the app's tables right now: a deleted row's, those of a row whose parent isn't here, and a link or a set that points at a row that isn't here. `sync_wait` says which row each of these waits for.
- **`SyncDb`:** the narrow database interface the engine uses (`run`, `all`, `transaction`, `refused`), which leaves room for a phone adapter.
- **`SyncLog`:** the shared code for the sync layout, segments, snapshots and status files, above the per-mode `BlobStore`.
- **`sync_meta.config`:** where the server keeps the sync target (transport, folder path or hub URL). The shell config holds only the secret's ref; if it is lost, the `reconnect` code shows.
- **`syncVersion`:** a counter the server bumps after every apply; the client's 30 s timer reloads page data when it changes.
- **Tailscale Serve, `ts.net`:** Tailscale's feature that serves a local server over HTTPS inside the tailnet, and the domain of those HTTPS addresses.
- **Tailscale, tailnet:** a private network service, and one account's private network. Until slice 4 only devices on the user's tailnet reach the user's server.
- **`tally`:** a deferred grow-only table for add-up counters, built only if users report lost counts.
- **Task:** a reusable thing the user does, kept in the Library (an exercise, "read"). Template Tasks are those that a habit template brings.
- **Tauri:** a desktop-app framework that uses the OS's web view and a Rust core; rejected, and kept open as a fallback if the Electron build proves too large or too slow.
- **Technical preview:** slice 1's unsigned `1.0.0-beta.N` builds for about 20 testers.
- **Tenant:** one hosted-hub account, with its own SQLite file and store.
- **`TenantPool`, fair queue:** `TenantPool` opens tenant files (downgrade guard, then migrations) and runs jobs in a tenant's context; the fair queue applies one batch for one tenant per tick, round-robin, so one busy tenant cannot stall the others.
- **Test vectors (`test/vectors/`):** fixed inputs with their expected outputs for the file format and the crypto; where a description and the vectors disagree, the vectors decide.
- **Tier-1 target:** one of the four targets slice 1 ships (macOS arm64 and x64, Windows x64, Linux x64). Windows and Linux on arm64 come later; slice 0 probes all six.
- **TLS:** the encryption under HTTPS.
- **`toastActivatorClsid`:** a fixed COM class id the app registers before its first notification. It must match the Start Menu shortcut, so that a notification's buttons still reach the app after the notification's own object is gone.
- **Today:** the app's main page, listing the day's habits.
- **Tombstone:** the record of a deleted row (`_del`, plus its last cells in `sync_shadow`); kept in v1.
- **Tombstone purge:** from slice 5a, a hub drops the cell values of tombstones older than `purgeDays` and keeps keys and clocks, through a synced marker that every replica applies, so deleted data leaves within a bound.
- **Trash sweep, wait set:** a trashed row is deleted for good once its `delete_after` deadline passes. The trash sweep writes that final delete, first waiting, as a courtesy, for every device in its wait set (devices with a status file, a segment or a forget row, minus removed ones) to pass the deadline.
- **UDF:** a user-defined SQL function, registered on one connection; a persistent trigger that calls one breaks other connections' writes.
- **`uid`:** see Event.
- **`uncaptured(fn)`:** runs a function with `capture` off in the same transaction; derived writers, migrations and remote applies use it.
- **UNVERIFIED:** marks a claim not yet checked on real systems or with the vendor; the slice or check named beside it records the result.
- **Upcaster:** code that converts records in an older format to the current one when reading them; v1 has none.
- **Updater:** the desktop shell's update component, built on electron-updater. It lives in the shell, so it works when the server fails.
- **Uptime Kuma:** a self-hosted monitoring tool that checks that a service answers; the hosted hub's health checks use it (slice 5b).
- **utilityProcess:** an Electron child process that runs the server.
- **UUIDv4, UUIDv5:** a random id, and an id derived by hashing a name within a namespace, so the same key always gives the same id.
- **v1 actions:** the actions of the app's `/api/v1` API, which API keys and the MCP server call.
- **VAPID:** the key pair a server uses to identify itself to browser push services for Web Push.
- **Variant:** a version of a habit, such as Push day A and Pull day B; most habits have one.
- **Vitest:** the test runner the project uses.
- **WAL, `wal_checkpoint(TRUNCATE)`:** SQLite's write-ahead log (the `-wal` file), and the command that writes it back into the database and empties it.
- **WCAG 2.2 AA:** the Web Content Accessibility Guidelines, version 2.2, level AA.
- **Web Push:** browser push notifications; they need HTTPS. The hosted hub sends them only to an allowlist of push-service hosts (the Web Push endpoint allowlist), with a per-account limit.
- **WebCrypto:** the standard Web Cryptography API, built into browsers and Node; the runtime-neutral sync core uses it for AES-256-GCM.
- **`will-download` rule:** the shell's download rule: it allows downloads from `ORIGIN` and `blob:` URLs that `ORIGIN` pages created, saves them through the native dialog and cancels the rest.
- **Wrapper protocol:** the messages the shell and the server's wrapper exchange over the MessagePort, such as `ready`, `fatal`, `call` and `reply`, and `quit`.
