# Integrations

Everything here lives in [Settings](settings.md), under **Other apps** and **Data**.

## Keys

A key lets something other than the app use your account: a Shortcut, a quick-log link, an AI assistant or a backup script.

1. Under **Settings → Keys**, press **Add a key** and give it a **Name** ("iPhone Shortcuts", "Claude").
2. Under **It may**, tick only the access it needs:

   | Access | Allows |
   | --- | --- |
   | **Read** | Read habits, logs and stats (values only, no notes) |
   | **Log** | Log, skip and undo, and add slips |
   | **Notes** | Read and write notes, the journal and [to-dos](todos.md) |
   | **Export** | Download a full export |
   | **Edit** | Create and change habits, Tasks, templates and views (an assistant's setup, and bulk changes) |
   | **Private habits** | See habits marked private, with their logs and notes |

3. Under **For**, choose **Every habit, now and later** or **Only some habits** (a private one says so). A key limited to some habits can't download an export.
4. **Make the key**, and copy it now. It is shown only once; the server keeps only its hash. Treat it like a password.

For a Shortcut, Read and Log are enough. For an AI assistant, Read lets it analyse; add Log if it may log for you, Edit if it may set up and change habits with you, and Notes only if it may read your notes, journal and to-dos.

The key list shows when each key was made and last used. **Revoke** stops a key at once. Changing your password can revoke them all with it ([Changing your password](settings.md#changing-your-password)).

### Private habits

A habit with **Keep it private** ticked on its page (**+ Private**) is kept from every key without **Private habits** access (and, with a passcode, hidden in the app too: see [Hide private habits on screen](habits.md#hide-private-habits-on-screen)): it isn't in describe, Today, logs, values, stats, notes or events, and nothing can log to it or change it. The same goes for the habits inside a private group or routine, and for the Tasks, fields, tags, Areas and identities only private habits have. A routine logged with such a key leaves a private habit inside it as it is, and says that one is left. A habit that points at a private one (its cue, its Instead) names it "a private habit". A saved view kept to a private habit, or to something only private habits have, isn't shown to such a key either, and it can't change one. Nor are a Stats board kept to one or with nothing but cards about them, and a Collection of nothing but their Tasks. Marking a habit private takes effect at once, also for keys made before.

Such a key is told how many habits it doesn't see (`access.privateLeftOut` in describe), so an assistant doesn't take what it sees for everything. Day notes and saved templates belong to no habit, so a key with Notes access still reads them. A full export holds everything, so a key without private access can't download one while any habit is private.

That stays so once a private habit is deleted for good. Nothing says any more whether a deleted habit was private, so such a key gets no event, no Stats card and no saved view about any habit that is gone, nor a view kept to a deleted identity (a full export made with it leaves them out too), and habits that were inside a private one are marked private themselves. What a setup change did is told in words only to the key that made it. The Tasks, tags, Collections, Areas and identities a private habit leaves behind are ordinary ones from then on: delete those too if their names say too much. So is a saved view that isn't kept to any of these, whatever its name or its search says.

Every log, skip and undo, from the app or a key, and every bulk change or change an assistant makes also goes into an append-only event log that records where it came from (the app, a key, a link, the MCP server, a reminder or an import). A habit or Task you edit by hand isn't in it, apart from a field's change of unit.

## Quick-log links

A link that logs as soon as it is opened: from a Shortcut, Siri, an NFC tag, a QR code or a home screen bookmark. The **Quick-log links** section builds one for you.

- `/q/<habit id>` opens the habit's quick log. Signed in, it works without a key, and what it did is said on Today, with Undo. When the habit isn't due, Today offers **Log it anyway**. While private habits are hidden, a link to one of them asks for the passcode first, and so does one with a name that no other habit has. When another website opened the link, ittracks asks before it logs. A script on another website needs a key. A link opened with a key alone answers with one sentence.
- `?go=1` logs "same as last time" at once.
- `?value=250` adds 250 to the habit's number (or replaces it, when the field is set to [replace a second log](tasks.md#fields-metrics)), and marks the habit done once the target is reached. Add `&field=Minutes` when the habit has several numbers. A [tracker](habits.md#trackers) logs any day.
- Without a value, the link marks the habit done (copying your last log when it has Tasks). With no last log to copy, it is done when none of its fields is required; a required field still asks.
- For a habit done [several times a day](habits.md#several-times-a-day), the link logs the time it is now and says how far the day is; between two times it logs nothing. `&time=20:00` logs that one, `&time=any` the one without a time, and `&time=all` the whole day.
- A tracker's link logs the number and says it with its unit ("Weight: Weight 72.5 kg"); a tracker is never done.
- For a break habit, the link logs a slip (`?value=3` logs three), or a resisted craving with `&craving=1`.
- `&key=itk_…` lets it work without signing in.
- `&reply=text` answers with one plain line ("Drink water: 6 of 8 glasses") that Siri can read out.

Programs can POST to the same address with the key in an `Authorization: Bearer itk_…` header instead of the link, and the options as JSON (`Content-Type: application/json`). Opening the same link twice within a few seconds logs once.

### Sent twice, counted once

A program on a shaky connection may send a log again because no answer came, though the first one arrived. To make that safe, give each log an id of its own: add `&id=` with any text to the link (up to 200 characters), or send it as `id` in the body or as an `Idempotency-Key` header. For a day, the same log sent again with the same id counts once: it gets the first answer, with "counted already" at the end (`repeated: true` in the JSON).

- Make a new id for every log, such as the time to the second, a counter or a random number, and keep it while the program tries again. A link with a fixed id would count once a day.
- In HTTP Shortcuts (Android), Tasker or Home Assistant, put a variable with the time or a random number after `&id=`. In a script: `curl --retry 5 --retry-all-errors -H "Authorization: Bearer itk_…" "https://<your server>/q/<habit id>?value=250&id=$(date +%s)"`.
- On an iPhone, add **Format Date** (the current date, with seconds) before **Get Contents of URL**, and put it after `&id=`. The phone may send a link again by itself when the connection drops.
- A log that was refused isn't kept, so it can be sent again with the same id once what was wrong is fixed.

Anyone with a link that has a key in it can log with it. Keep such links private, and revoke the key if one gets out.

### iPhone: Shortcuts, Siri and NFC

1. In Shortcuts, make a new shortcut with **Get Contents of URL** and paste the link.
2. To be asked for the amount each time, add **Ask for Input** (Number) first, and put its answer in place of the value in the link.
3. Add **Show Result** or **Speak Text** with the contents, and turn on **Answer in plain text** on the settings page.
4. Name it like you would say it ("Log water") to use it with Siri. For an NFC tag: Automation → NFC → run this shortcut.
5. For a button on the home screen, open the shortcut's menu and pick **Add to Home Screen**. A tap on it logs without opening ittracks: with `&craving=1`, it counts a craving you resisted.

### Android, QR codes and home screen

An app such as HTTP Shortcuts or Tasker can call the link from a home screen button or an NFC tag. An NFC tag or QR code that just holds the link opens it in the browser, which logs and shows the result. Habits [in the app icon's menu](settings.md#app-icon-shortcuts) appear when you long-press the app icon.

## AI assistants (MCP)

Claude, Cursor and other assistants that support MCP can read your habits, run statistics on your server (trends, before/after tests, weekday patterns, correlations, unusual days, each with its sample size and caveats) and point to the logs their answers rest on. They can also set up habits with you: you say what you want to start, they suggest a few ways to do it, and they make the one you pick. They log and change things only when you ask.

### Set it up

**Settings → Other apps → AI assistants** walks you through it: pick your assistant, make its key there, and follow its steps. Once the assistant has used the key, the page says **Connected**.

The key's access: **Read**, plus **Log** if it may log for you, **Notes** if it may read your notes and to-dos, and **Edit** if it may set up and change habits (setup and bulk changes need a key for every habit). Leave **Private habits** off to keep the habits you marked private from the assistant: see [Private habits](#private-habits).

**Claude Desktop**: press **Download the Claude extension** and open the file (double-click it, or drag it onto Claude Desktop). Press Install, paste the key when Claude asks for it, and turn the extension on. Claude Desktop brings its own Node.js and keeps the key in your system's keychain, so nothing else is installed or edited. The extension holds your server's address, which you can change in its settings in Claude; one downloaded from the desktop app holds none and finds the app on the computer. To update it, download and open it again.

To set Claude Desktop up by hand instead (this needs Node.js 18 or newer), save `ittracks-mcp.mjs` in `~/.ittracks/`. Keep it out of Documents, Desktop and Downloads: macOS doesn't let Claude Desktop read those, and the assistant then fails to start. In Terminal (it prints where the file is):

```sh
mkdir -p ~/.ittracks && curl -fsS https://<your server>/ittracks-mcp.mjs -o ~/.ittracks/ittracks-mcp.mjs && echo ~/.ittracks/ittracks-mcp.mjs
```

From the repository, `make mcp` copies `static/ittracks-mcp.mjs` there and prints the config below with your path filled in. Run it again after pulling to update the copy. Then in Claude Desktop: Settings → Developer → Edit Config, and add this, with the path the command printed in place of `/Users/you/.ittracks/ittracks-mcp.mjs` (Claude Desktop needs the whole path, not `~`):

```json
{
  "mcpServers": {
    "ittracks": {
      "command": "node",
      "args": ["/Users/you/.ittracks/ittracks-mcp.mjs"],
      "env": { "ITTRACKS_URL": "http://localhost:3000", "ITTRACKS_KEY": "itk_…" }
    }
  }
}
```

Restart Claude Desktop after saving. If you move to the extension later, take `ittracks` out of this file, so Claude doesn't have it twice.

**Claude Code** (needs Node.js 18 or newer): one command puts the script in `~/.ittracks/` and adds it for all your projects. The settings page shows it with your address and key:

```sh
mkdir -p ~/.ittracks && curl -fsS http://localhost:3000/ittracks-mcp.mjs -o ~/.ittracks/ittracks-mcp.mjs && claude mcp add --scope user ittracks -e ITTRACKS_URL=http://localhost:3000 -e ITTRACKS_KEY=itk_… -- node ~/.ittracks/ittracks-mcp.mjs
```

**Other MCP clients** (Cursor, Windsurf, VS Code and others): run `node ~/.ittracks/ittracks-mcp.mjs` (the whole path where a client asks for one) as a stdio server with the two variables `ITTRACKS_URL` and `ITTRACKS_KEY` set. The settings page shows the config most of them take.

Without `ITTRACKS_URL` the script looks for the ittracks desktop app on the same computer, and stops with a message when it isn't running; it never guesses an address. `ITTRACKS_URL` must be reachable from the computer the assistant runs on: `http://localhost:3000` when the server runs on the same machine, or the server's `https://…ts.net` address for a [private server with Tailscale](private-server.md#ai-assistants-mcp).

Claude on the web and on phones, and ChatGPT, can only reach a server on the internet over HTTPS with sign-in (a remote MCP server). ittracks doesn't offer that yet, so use Claude Desktop, Claude Code or another assistant that runs on your computer.

### What it can do

The tools come from your server, so a new tool needs no new file, and a key only sees the tools it may use. After an update of ittracks, an assistant that was open meanwhile may show the old ones until it is restarted.

- **Understand**: `describe` explains what is tracked (archived habits only with `archived: true`; `compact: true` gives ids and names only, for a first look); `today`, `logs`, `values` and `record` read days, logs and single records. `today` with `ahead: 7` adds what is due on each of the next 7 days, as [Look ahead](logging.md#look-ahead) does, and says how long you focused today.
- **Analyse**: `habit_summary`, `series` and `correlate` do the maths on the server; `stats_describe`, `stats_trend`, `stats_compare` and `stats_groups` run real statistics (confidence intervals, trends with a change point, t-tests, Mann-Whitney, Fisher's exact test, Kruskal-Wallis and ANOVA, effect sizes), each with n, a plain reading and caveats. Answers carry refs (`log:<id>`, `day:<date>`…) the assistant can cite and open.
- **Log** (needs Log): `log_done` (with `time` for one time of a habit done [several times a day](habits.md#several-times-a-day)), `log_value`, `log_task`, `log_skip`, `log_undo`, `log_slip`, `remove_slip`, `log_craving`, `log_plan` (what Today and the log screen do without logging: tick tomorrow's prep, start a resting rotation early or take that back, swap or re-pick a day's Task), `log_focus` (give a stretch of [focus time](logging.md#focus-time) to a habit, or delete it), and `bulk` / `bulk_undo` ([Bulk editing](bulk-editing.md)).
- **A lost connection** doesn't log twice: when no answer comes, the script sends the same call again, and the server counts it once. When it gives up, it tells the assistant that it may ask again, and that counts once too. An older copy of the script or the extension doesn't do this: download it again to update it.
- **Log many at once** (needs Log): `log_many` takes a list of logs (a value backfilled over many days, several habits done today, a value changed on many logs). It shows each one before and after first and saves nothing; once you agree it logs all of them or none, and `log_restore` puts every day back as it was, for a day. An entry it can't log (no such habit, a day that isn't there yet) comes back with what is wrong, beside the ones it can. A day logged again since stays as it is. `log_undo` gives an undo id too, so a log taken away by mistake comes back with its values, time and level. Every log tool answers the day before and after the call (status, level, progress, time) and whether it changed anything. An argument a tool doesn't have, or a time that isn't one, is refused with what it takes, so nothing is left out without a word.
- **To-dos** (needs Log, and a key for every habit): `todo_add` adds a [to-do](todos.md) for a day, by a day, for any day or for Someday, a list to tick, or one that comes back; `todo_remove` removes one. With Notes access too, `todos` reads them and `todo_change` does what their card does: tick one, change its words, day, time or repeat, tick, add or take off a line of a list, or keep the list for next time.
- **Notes** (needs Notes): `search_notes`, `write_day_note`, `write_log_note`. A [note on a set](logging.md#the-log-screen) is written with its set: `note` beside the values in `log_task`. A [drop](logging.md#the-log-screen) is a set there with `"kind": "drop"`, a few more after a short pause one with `"kind": "pause"`; `values` says the same, under the number of the set it hangs on. A [warm-up](logging.md#the-log-screen) is `"kind": "warmup"`, under the number of the set after it, and counts nowhere; `"failure": true` says a set went to failure. Sets of two Tasks done in turns (a [superset](logging.md#the-log-screen)) say so there: `superset` is `A1` for the first Task of superset A in that log, `A2` for the second, and is written the same way in `log_task`.
- **Set up** (needs Edit): `setup_guide`, `setup_read`, `setup` and `setup_undo`. See below.
- `events` reads the event log.

### Set things up by talking

Tell the assistant what you want ("I want to start learning Spanish", "make my gym days A and B with a rest day between", "move my evening habits into one routine"). It asks what it needs, suggests two or three ways to do it, and once you pick one it shows you exactly what it will make before anything is saved. Nothing changes until you say yes: the assistant is told to show you the preview and wait, and ittracks refuses a change that wasn't previewed first.

What it can make or change is everything the editors and Settings can: habits and the habits inside them (groups, routines), Variants and schedules (fixed days, N times a week, every N days, rotations with rest days, weekly cycles, phases for a program), Tasks with their fields (from a Task type or from scratch), steps and Tasks inside them, choice options, targets and levels, cues, reminders, break-habit plans, templates (from the Gallery, from scratch, or kept from one of your habits), views, measures (formulas such as `[Weight] * [Reps]`), Stats boards and cards and the number a habit shows on Today, your day start and parts of the day, units, groupings and tags, Task types, starter packs, Areas, identities, pauses and vacations, Library Collections, home screen shortcuts, the theme, your goal for a day's focus, whether a log [leads you through it one set at a time](logging.md#one-set-at-a-time) and how long it rests, deleting a habit or Task, and answering Today's suggestion to raise a habit's targets (Raise or Not yet). It can read one setting across all your habits at once (`setup_read` ref `habits`, with `fields` such as `unlogged` or `cue.time`), and change one Slot at a time (a target, the sets, the Minimum) without sending the whole habit again; a number the habit can't take, such as a Minimum while Levels are off, is named in the preview instead of being dropped quietly. Everything goes through the same checks as the editors, so it can't save anything you couldn't save by hand.

It can't change your password, keys, passcode, reminder devices, backups, sync or updates, it can't restore a backup over your data or delete all of it, and it can't run the focus timer: those stay yours to do in the app.

A change made this way can be undone for a day: ask the assistant to undo it. A deleted habit or Task comes back only within a day, as in the app, so the assistant suggests archiving instead. Every change also shows in the event log as coming from the assistant. In Claude Desktop, the **start_habit** prompt starts this conversation for you.

What the assistant reads is sent to its provider, so pick the key's access with that in mind. Try asking it for a weekly review, whether your sleep affects your training, or whether a new routine made a difference.

## Export and import

**Settings → Data**:

- **Everything (JSON)**: a full backup of habits, Tasks, every log, slip, note and setting. It imports here or on another ittracks server, keeping ids so links keep working.
- **Tables (CSV)**: a zip of tidy tables (one row per logged value and per part of a log's time, per habit day, per habit and per field) with a README that explains every column. For Excel, Google Sheets, Python, R or an AI chat.

### Restore

Under **Restore from a backup**, pick a JSON export. It shows who made it, when, and what it holds. Press **Replace my data**, then **Replace** (or **Keep what is here** to stop): a copy of what is here now is kept in the backups folder first (**Before a restore** under Settings › Backups), and if that fails nothing is replaced.

Restoring replaces every habit, Task, log, note and setting in the account. Your login, keys and reminder devices stay. A delete still waiting in the file stays waiting, with its Put back; one whose time has passed since comes back archived. The event log keeps its numbers, so a script reading `events` with `after` goes on where it was. To go back, restore the copy it kept from its row under Settings › Backups; the message after the restore names it. Large files need the server's `BODY_SIZE_LIMIT` raised (the Docker image sets 50M).

### From a script

A key with **Export** access downloads the same files, for example for a nightly backup:

```sh
curl -H "Authorization: Bearer itk_…" "http://localhost:3000/api/v1/export?format=csv" -o ittracks.zip
```

Use `format=json` for the full backup. Without **Notes** access, notes, those on a set too, journal entries and text values are left out of the export.

Other exports: one habit as a [template](templates.md), the [journal as Markdown](notes-and-journal.md#export-to-obsidian), [every log as CSV](stats.md#download-your-logs) from Stats, and [a page to print](logging.md#a-page-to-print) for the habits and dates you pick.

The actions behind the MCP server (`/api/v1/actions`) are still changing and aren't documented for other uses yet.
